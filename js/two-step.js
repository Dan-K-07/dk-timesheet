"use strict";

/* =====================================================================
   Two-step login, shared by DK Timesheet and DK Jobs.

   After the password, an account with an authenticator set up also needs
   the 6-digit code from it. Supabase calls a login with only a password
   "aal1" and one with a code "aal2". Once supabase/migrations/
   20261226120000_two_step_login.sql has been run, the database and file
   stores refuse aal1, so the code can't be skipped by avoiding the apps.

   A device that isn't fully logged in never syncs: with only a password the
   database answers "nothing here", which must not be mistaken for an empty
   account. Changes waiting on the device stay there until it's logged in.

   How to set up, turn on, undo and get back in: docs/two-step-login.md
   ===================================================================== */

var twoStep = { factors: null, loading: false, adding: null, name: "", code: "", busy: false, error: "" };

/* ---------- What a login still needs ---------- */
function loginLevel(session) {
  try {
    var part = session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).aal || "aal1";
  } catch (e) { return "aal1"; }
}
function authenticatorsOf(user) {
  return ((user && user.factors) || []).filter(function (f) { return f.factor_type === "totp" && f.status === "verified"; });
}
function needsLoginCode(session) {
  return !!session && loginLevel(session) !== "aal2" && authenticatorsOf(session.user).length > 0;
}
// The same, for the login saved on this device (it may be too old to use).
function storedLoginNeedsCode() {
  try { return needsLoginCode(JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null")); } catch (e) { return false; }
}
function onTwoStepScreen() { return state.authMode === "code" || state.authMode === "setup"; }

/* Every login goes through here. next: "reset" when choosing a new password. */
function enterSession(session, next) {
  if (needsLoginCode(session)) { showTwoStepScreen("code", next); return; }
  if (next === "reset") { state.authMode = "reset"; state.authChecking = false; render(); return; }
  state.authMode = "login";
  startSession(session.user);
}
function showTwoStepScreen(mode, next) {
  if (state.authed) endSession(); // stops syncing; everything saved on the device stays
  state.authMode = mode;
  state.authNext = next || "";
  state.authChecking = false;
  state.authBusy = false;
  state.authError = state.authInfo = "";
  if (mode === "setup") twoStep.adding = null;
  twoStep.error = "";
  render();
}

/* Login news from Supabase while a code or setup screen is showing. Coming
   back from the authenticator app sends one, and must not clear the screen.
   Returns true if there's nothing more to do. */
function twoStepHandled(event, session) {
  if (event === "MFA_CHALLENGE_VERIFIED" && session) useNewToken(session);
  if (!session) return false;
  if (needsLoginCode(session)) {
    if (state.authMode !== "code") showTwoStepScreen("code", state.authMode === "reset" ? "reset" : "");
    return true;
  }
  if (state.authMode === "code") {
    // The code was entered in another tab, or the authenticators were removed.
    if (!state.authBusy) enterSession(session, state.authNext);
    return true;
  }
  if (state.authMode === "setup") {
    if (loginLevel(session) === "aal2" && !twoStep.busy) enterSession(session);
    return true;
  }
  return false;
}
// Live updates keep using the old password-only login unless told.
function useNewToken(session) {
  try { Promise.resolve(getSupabase().realtime.setAuth(session.access_token)).catch(function () {}); } catch (e) {}
}

/* The database refused this device (Postgres error 42501). Ask Supabase what
   the login is missing and show that screen. Returns true if it did. */
async function handleRefused(e) {
  if (!e || e.code !== "42501") return false;
  var res;
  try { res = await getSupabase().auth.refreshSession(); } catch (err) { return false; }
  var session = res.data && res.data.session;
  if (!session) {
    var status = res.error && res.error.status;
    if (!status || status >= 500 || status === 429) return false; // couldn't ask: try again later
    // This login was ended when two-step login was turned on elsewhere.
    try { await getSupabase().auth.signOut({ scope: "local" }); } catch (err) {}
    if (state.authed) endSession();
    toast("Please log in again. Anything this device hasn\u2019t sent yet is safe and will go up once you\u2019re in.", 8000);
    return true;
  }
  if (loginLevel(session) === "aal2") return false;
  showTwoStepScreen(needsLoginCode(session) ? "code" : "setup");
  return true;
}

/* ---------- Checking a code ---------- */
function cleanCode(v) { return String(v || "").replace(/\D/g, ""); }
function codeProblem(e) {
  var status = e && e.status, code = e && e.code;
  if (code === "mfa_verification_failed" || code === "mfa_verification_rejected") {
    return "That code didn\u2019t work. Codes change every 30 seconds, so try the newest one for DK Timesheet. If it keeps failing, check your phone sets its time automatically.";
  }
  if (status === 429) return "Too many tries. Wait a minute, then try again.";
  if (!status) return "Couldn\u2019t check the code. Check your connection and try again.";
  return "Couldn\u2019t check the code (" + errMessage(e) + ").";
}
// Any of the account's authenticators will do, so try the code against each.
async function checkLoginCode(code) {
  var mfa = getSupabase().auth.mfa, list = await mfa.listFactors(), last = null;
  if (list.error) throw list.error;
  for (var i = 0; i < list.data.totp.length; i++) {
    var res = await mfa.challengeAndVerify({ factorId: list.data.totp[i].id, code: code });
    if (!res.error) return;
    last = res.error;
    if (last.code !== "mfa_verification_failed") break;
  }
  if (last) throw last;
}
async function submitLoginCode(typed) {
  if (state.authBusy) return;
  var code = cleanCode(typed), next = state.authNext;
  if (code.length !== 6) { state.authError = "Enter the 6-digit code."; render(); return; }
  state.authBusy = true;
  state.authError = "";
  render();
  var session = null, problem = null;
  try {
    await checkLoginCode(code);
    var res = await getSupabase().auth.getSession();
    session = res.data && res.data.session;
    // No authenticators left (they were removed): get an up-to-date login.
    if (session && needsLoginCode(session)) {
      res = await getSupabase().auth.refreshSession();
      session = res.data && res.data.session;
    }
  } catch (e) { problem = e; }
  state.authBusy = false;
  if (state.authMode !== "code") return; // logged out meanwhile
  if (problem) { state.authError = codeProblem(problem); render(); return; }
  if (!session) { showTwoStepScreen("login"); return; }
  useNewToken(session);
  enterSession(session, next);
}

/* ---------- The login screens ---------- */
function gateMessage() { return state.authError ? '<div class="gate-error" role="alert">' + escapeHtml(state.authError) + '</div>' : ""; }
function renderTwoStepGate() {
  var back = '<button type="button" class="link-btn" data-two-step="leave">' + (state.authNext === "reset" ? "Cancel" : "Back to log in") + '</button>';
  if (state.authMode === "setup") {
    return '<div class="gate-sub">This account needs an authenticator app before it can open your data.</div>' +
      '<div class="two-step-gate" id="twoStepBody">' + twoStepBody() + '</div>' + back;
  }
  return '<div class="gate-sub">Enter the 6-digit code from your authenticator app' + (state.authNext === "reset" ? " to choose a new password" : "") + '.</div>' +
    '<form id="twoStepLogin" novalidate>' +
      '<label class="auth-label" for="loginCode">Code</label>' + codeBox("loginCode", "", state.authBusy) +
      gateMessage() +
      '<button type="submit" class="btn btn-primary auth-submit"' + (state.authBusy ? " disabled" : "") + '>' + (state.authBusy ? "Checking\u2026" : "Continue") + '</button>' +
    '</form>' +
    '<p class="gate-info">Lost your phone? Codes in Apple Passwords are on your other Apple devices too.</p>' + back;
}
function codeBox(id, value, disabled) {
  return '<input type="text" id="' + id + '" class="field-input auth-input code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" value="' +
    escapeHtml(value) + '"' + (disabled ? " disabled" : "") + '>';
}
function focusLoginCode() { var el = document.getElementById("loginCode"); if (el && !el.disabled) el.focus(); }

/* ---------- Settings: the authenticators ---------- */
function renderTwoStepCard(cls) {
  return '<div class="card ' + cls + '" id="twoStepCard"><h3 class="settings-title">Two-step login</h3><div id="twoStepBody">' + twoStepBody() + '</div></div>';
}
function twoStepBody() {
  var error = twoStep.error ? '<p class="gate-error" role="alert">' + escapeHtml(twoStep.error) + '</p>' : "";
  if (twoStep.adding) return renderAddAuthenticator(error);
  var setup = state.authMode === "setup" && !state.authed;
  if (!setup) {
    if (!state.user) return '<p class="settings-help">Connect to the internet to see or change this.</p>';
    if (!twoStep.factors) {
      if (!twoStep.loading && !twoStep.error) setTimeout(loadAuthenticators, 0);
      return error ? error + '<button type="button" class="btn btn-sm" data-two-step="reload">Try again</button>' : '<p class="settings-help">Checking\u2026</p>';
    }
  }
  var list = setup ? [] : twoStep.factors, busy = twoStep.busy ? " disabled" : "";
  var intro = !list.length
    ? "Logging in will need your password and a 6-digit code from an authenticator app, such as Apple Passwords, Google Authenticator or 1Password. You\u2019re only asked when you log in, not each time you open the app." + (setup ? "" : " Turning it on logs out your other devices; anything they haven\u2019t sent yet is kept and goes up when you log back in.")
    : list.length === 1
      ? "<b>On.</b> If this app copies its codes to your other devices, as Apple Passwords does, one is enough. If it\u2019s only on one device, add a second in case you lose it."
      : "<b>On.</b> A code from any of these works. Keep at least two, so losing one doesn\u2019t lock you out.";
  var rows = list.map(function (f) {
    var name = f.friendly_name || "Authenticator";
    return '<div class="two-step-row"><span>' + escapeHtml(name) + '<small>Added ' + new Date(f.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) + '</small></span>' +
      (list.length > 1 ? '<button type="button" class="link-btn" data-two-step="remove" data-id="' + escapeHtml(f.id) + '" aria-label="Remove ' + escapeHtml(name) + '"' + busy + '>Remove</button>' : "") + '</div>';
  }).join("");
  return '<p class="settings-help">' + intro + '</p>' + rows +
    '<form class="two-step-form" id="twoStepStart" novalidate>' +
      '<label class="auth-label" for="twoStepName">' + (list.length ? "Name for the next device" : "Name for this device") + '</label>' +
      '<div class="two-step-line"><input type="text" id="twoStepName" class="field-input" maxlength="40" autocomplete="off" placeholder="' + (list.length ? "e.g. MacBook" : "e.g. iPhone") + '" value="' + escapeHtml(twoStep.name) + '">' +
      '<button type="submit" class="btn btn-primary"' + busy + '>' + (list.length ? "Add device" : "Set up") + '</button></div>' +
    '</form>' + error;
}
function renderAddAuthenticator(error) {
  var a = twoStep.adding, busy = twoStep.busy ? " disabled" : "";
  return '<p class="settings-help"><b>1.</b> In the authenticator app on <b>' + escapeHtml(a.name) + '</b>, add an account and scan this:</p>' +
    '<img class="two-step-qr" src="' + escapeHtml(a.qr) + '" alt="QR code for your authenticator app" width="180" height="180">' +
    '<p class="settings-help">On the same device? <a href="' + escapeHtml(a.uri) + '">Open it in your authenticator app</a>, or type this key in:</p>' +
    '<div class="two-step-key"><code>' + escapeHtml(a.secret.replace(/(.{4})(?=.)/g, "$1 ")) + '</code><button type="button" class="link-btn" data-two-step="copy">Copy key</button></div>' +
    '<form class="two-step-form" id="twoStepConfirm" novalidate>' +
      '<label class="auth-label" for="twoStepCode"><b>2.</b> Enter the 6-digit code it shows</label>' +
      '<div class="two-step-line">' + codeBox("twoStepCode", twoStep.code, twoStep.busy) +
      '<button type="submit" class="btn btn-primary"' + busy + '>' + (twoStep.busy ? "Checking\u2026" : twoStep.factors && twoStep.factors.length ? "Add device" : "Turn on") + '</button></div>' +
    '</form>' + error +
    '<button type="button" class="link-btn" data-two-step="cancel"' + busy + '>Cancel</button>';
}
// Redraws just this card, so nothing half-typed elsewhere in Settings is lost.
function paintTwoStep(focusId) {
  var body = document.getElementById("twoStepBody");
  if (!body) return;
  body.innerHTML = twoStepBody();
  var el = focusId && document.getElementById(focusId);
  if (el) el.focus();
}
function forgetTwoStep() { twoStep = { factors: null, loading: false, adding: null, name: "", code: "", busy: false, error: "" }; }

async function loadAuthenticators() {
  if (twoStep.loading || !state.user) return;
  twoStep.loading = true;
  var res;
  try { res = await getSupabase().auth.mfa.listFactors(); } catch (e) { res = { error: e }; }
  twoStep.loading = false;
  if (res.error) twoStep.error = "Couldn\u2019t check this (" + errMessage(res.error) + ").";
  else { twoStep.factors = res.data.totp; twoStep.error = ""; }
  paintTwoStep();
}

async function startAuthenticator(name) {
  name = String(name || "").trim();
  twoStep.name = name;
  if (!name) { twoStep.error = "Give the device a name, so you can tell them apart."; paintTwoStep("twoStepName"); return; }
  twoStep.busy = true; twoStep.error = "";
  paintTwoStep();
  try {
    var mfa = getSupabase().auth.mfa, list = await mfa.listFactors();
    if (list.error) throw list.error;
    // Clear away any setup that was started but not finished.
    var unfinished = list.data.all.filter(function (f) { return f.status !== "verified"; });
    for (var i = 0; i < unfinished.length; i++) await mfa.unenroll({ factorId: unfinished[i].id });
    var res = await mfa.enroll({ factorType: "totp", friendlyName: name, issuer: "DK Timesheet" });
    if (res.error) throw res.error;
    var t = res.data.totp;
    // The picture arrives as plain SVG text; encode it so every browser shows it.
    twoStep.adding = { id: res.data.id, name: name, secret: t.secret, uri: t.uri, qr: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(t.qr_code.slice(t.qr_code.indexOf("<"))) };
    twoStep.code = "";
  } catch (e) {
    twoStep.error = e && e.code === "mfa_factor_name_conflict" ? "You already have a device with that name." : "Couldn\u2019t start (" + errMessage(e) + ").";
  }
  twoStep.busy = false;
  paintTwoStep(twoStep.adding ? "twoStepCode" : "twoStepName");
}

async function confirmAuthenticator(typed) {
  if (twoStep.busy || !twoStep.adding) return;
  var code = cleanCode(typed), id = twoStep.adding.id;
  twoStep.code = code;
  if (code.length !== 6) { twoStep.error = "Enter the 6-digit code."; paintTwoStep("twoStepCode"); return; }
  twoStep.busy = true; twoStep.error = "";
  paintTwoStep();
  var res;
  try { res = await getSupabase().auth.mfa.challengeAndVerify({ factorId: id, code: code }); } catch (e) { res = { error: e }; }
  twoStep.busy = false;
  if (res.error) {
    twoStep.code = "";
    if (res.error.code === "mfa_factor_not_found") { twoStep.adding = null; twoStep.error = "That took too long, so the setup expired. Start again, and delete the DK Timesheet entry you just added to the app."; paintTwoStep(); return; }
    twoStep.error = codeProblem(res.error);
    paintTwoStep("twoStepCode");
    return;
  }
  var first = !(twoStep.factors && twoStep.factors.length), setup = state.authMode === "setup";
  forgetTwoStep();
  var now = await getSupabase().auth.getSession(), session = now.data && now.data.session;
  if (session) useNewToken(session);
  toast(first ? "Two-step login is on. Your other devices will ask you to log in again." : "Added. A code from either device works.", 6000);
  if (setup && session) enterSession(session); else paintTwoStep();
}

async function cancelAuthenticator() {
  var a = twoStep.adding;
  twoStep.adding = null; twoStep.code = ""; twoStep.error = "";
  paintTwoStep();
  if (a) { try { await getSupabase().auth.mfa.unenroll({ factorId: a.id }); } catch (e) {} }
}

async function removeAuthenticator(id) {
  var f = (twoStep.factors || []).filter(function (x) { return x.id === id; })[0];
  if (!f || twoStep.busy) return;
  if (!confirm("Remove \u201c" + (f.friendly_name || "Authenticator") + "\u201d? Its codes will stop working. Any device you logged in with it will ask for a new code.")) return;
  twoStep.busy = true; twoStep.error = "";
  paintTwoStep();
  var res;
  try { res = await getSupabase().auth.mfa.unenroll({ factorId: id }); } catch (e) { res = { error: e }; }
  twoStep.busy = false;
  if (res.error) { twoStep.error = "Couldn\u2019t remove it (" + errMessage(res.error) + ")."; paintTwoStep(); return; }
  twoStep.factors = null;
  // If this device logged in with it, ask for a code now rather than in the middle of something later.
  try { await getSupabase().auth.refreshSession(); } catch (e) {}
  toast("Removed.");
  paintTwoStep();
}

async function leaveTwoStep() {
  forgetTwoStep();
  try { await getSupabase().auth.signOut({ scope: "local" }); } catch (e) {}
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  state.authNext = "";
  showTwoStepScreen("login");
}

/* ---------- Clicks and typing (works on both apps' pages) ---------- */
document.addEventListener("click", function (ev) {
  var el = ev.target.closest && ev.target.closest("[data-two-step]");
  if (!el || el.disabled) return;
  var what = el.getAttribute("data-two-step");
  if (what === "leave") leaveTwoStep();
  else if (what === "cancel") cancelAuthenticator();
  else if (what === "remove") removeAuthenticator(el.getAttribute("data-id"));
  else if (what === "reload") { twoStep.error = ""; paintTwoStep(); }
  else if (what === "copy" && twoStep.adding) {
    var done = function () { toast("Key copied."); }, failed = function () { toast("Couldn\u2019t copy. Press and hold the key to copy it."); };
    if (navigator.clipboard) navigator.clipboard.writeText(twoStep.adding.secret).then(done, failed); else failed();
  }
});
document.addEventListener("submit", function (ev) {
  var id = ev.target.id, val = function (box) { return document.getElementById(box).value; };
  if (id === "twoStepLogin") { ev.preventDefault(); submitLoginCode(val("loginCode")); }
  else if (id === "twoStepStart") { ev.preventDefault(); if (!twoStep.busy) startAuthenticator(val("twoStepName")); }
  else if (id === "twoStepConfirm") { ev.preventDefault(); confirmAuthenticator(val("twoStepCode")); }
});
document.addEventListener("input", function (ev) {
  if (ev.target.id === "twoStepName") twoStep.name = ev.target.value;
  if (ev.target.id === "twoStepCode") twoStep.code = ev.target.value;
  // Typed or filled in by the phone: no need to press the button as well.
  if (ev.target.id === "loginCode" && cleanCode(ev.target.value).length === 6) submitLoginCode(ev.target.value);
});
