"use strict";

/* =====================================================================
   Safe syncing, shared by DK Timesheet and DK Jobs.

   Each account has one row holding everything. A device that has been
   offline used to send its whole copy and wipe out anything changed
   elsewhere. Now each device remembers the copy it last had from the
   account (the "synced copy"), and:
     1. only overwrites the row if it's still that version (updated_at);
     2. otherwise fetches the newer row, combines the two, and tries again.
   ===================================================================== */

/* ---------- Combining two copies ---------- */
function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  var ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(function (k) { return Object.prototype.hasOwnProperty.call(b, k) && sameData(a[k], b[k]); });
}
function copyData(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function isPlainObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

// Turns a list into { keys, map } so rows can be matched up: by id, or by
// from / name for the few lists without ids, or by the value itself.
function keyedList(list) {
  var out = { keys: [], map: new Map() };
  (Array.isArray(list) ? list : []).forEach(function (x) {
    var k = isPlainObject(x) ? String(x.id || x.from || x.name || JSON.stringify(x)) : JSON.stringify(x), key = k, n = 1;
    while (out.map.has(key)) key = k + "#" + (++n); // never lose a row to a repeated id
    out.keys.push(key);
    out.map.set(key, x);
  });
  return out;
}

/* base = what both devices started from (undefined if not known), mine =
   this device, theirs = the account. Changed on one side only: that change
   is kept. Changed on both: opts.mineWins decides, and opts.onConflict is
   told. Deleted on one side but changed on the other: kept. */
function mergeData(base, mine, theirs, opts, path) {
  path = path || [];
  if (sameData(mine, theirs) || (base !== undefined && sameData(base, theirs))) return mine;
  if (base !== undefined && sameData(base, mine)) return theirs;
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    var b = keyedList(base), m = keyedList(mine), t = keyedList(theirs), out = [];
    // Keep the order of whichever side changed it, with the other's additions at the end.
    var first = sameData(b.keys, t.keys) ? m : t, second = first === m ? t : m;
    first.keys.concat(second.keys.filter(function (k) { return !first.map.has(k); })).forEach(function (k) {
      var row = mergeData(b.map.get(k), m.map.get(k), t.map.get(k), opts, path.concat([m.map.get(k) || t.map.get(k)]));
      if (row !== undefined) out.push(row);
    });
    return out;
  }
  if (isPlainObject(mine) && isPlainObject(theirs)) {
    var from = isPlainObject(base) ? base : {}, res = {};
    Object.keys(mine).concat(Object.keys(theirs).filter(function (k) { return !(k in mine); })).forEach(function (k) {
      var v = mergeData(from[k], mine[k], theirs[k], opts, path.concat([k]));
      if (v !== undefined) res[k] = v;
    });
    return res;
  }
  if (opts.onConflict) opts.onConflict(path);
  return opts.mineWins ? mine : theirs;
}

// Database times without a time zone are UTC.
function syncTime(v) {
  var s = String(v || "");
  return Date.parse(/(Z|[+-]\d\d(:?\d\d)?)$/i.test(s) ? s : s.replace(" ", "T") + "Z") || 0;
}

/* A setting still at its default on a device with no synced copy (just logged
   in, first fetch failed) isn't a choice: use the account's instead. */
function preferAccountSettings(mine, theirs, defaults) {
  Object.keys(defaults).forEach(function (k) { if (k in theirs && sameData(mine[k], defaults[k])) mine[k] = copyData(theirs[k]); });
}

/* ---------- Logging out ----------
   Takes your data off this browser. Both apps share one login, and on the
   combined site one store, so both are cleared. An app with changes the
   account hasn't got yet is left alone: they're sent at the next login.
   What stays: the light/dark choice, this device's id and whether Google
   Calendar is connected. */
var SAVED_DATA = [
  { unsynced: "dk_timesheet_unsynced_v1", keys: ["dk_timesheet_entries_v1", "dk_timesheet_settings_v1", "dk_timesheet_expenses_v1", "dk_timesheet_last_rate_v1", "dk_timesheet_synced_copy_v1"] },
  { unsynced: "dk_jobs_unsynced_v1", keys: ["dk_jobs_data_v1", "dk_jobs_synced_copy_v1"] }
];
function clearSavedData() {
  SAVED_DATA.forEach(function (app) {
    try { if (!localStorage.getItem(app.unsynced)) app.keys.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
  });
  try { sessionStorage.removeItem("dk_jobs_gcal_token_v1"); } catch (e) {}
}
// Waits for the last changes to be sent, but not for ever.
function giveUpAfter(ms, job) {
  return Promise.race([job, new Promise(function (done) { setTimeout(done, ms); })]);
}

/* ---------- Talking to the account's row ----------
   o.client()        the Supabase client
   o.table, o.columns   which row, and which columns hold the data
   o.storageKey      where the synced copy is kept on this device
   o.clientId()      this device's id
   o.userId()        who is signed in now
   o.pending(uid)    the note of changes not sent yet: { at, base } or null
   o.read()          what's saved on this device: { column: value }
   o.clean(row)      the same shape from an account row, tidied up
   o.prepare(base, mine, theirs)   optional, may adjust mine and theirs before combining
   o.apply(content, info)   save this content on the device (not send it)
   o.rebased(uid)    the synced copy changed while changes are still waiting */
function createRowSync(o) {
  var base = null, baseUid = null, unanswered = [], queue = Promise.resolve();

  function loadBase(uid) {
    if (baseUid === uid) return;
    baseUid = uid; base = null; unanswered = [];
    try {
      var b = JSON.parse(localStorage.getItem(o.storageKey) || "null"), note = o.pending(uid);
      // The changes waiting must have started from this copy (another tab may
      // have replaced it). If not, it's safer to combine without one.
      if (b && b.uid === uid && b.version && (!note || note.base === b.version)) base = b;
    } catch (e) {}
  }
  function setBase(uid, version, content) {
    baseUid = uid;
    base = { uid: uid, version: version, content: copyData(content) };
    try { localStorage.setItem(o.storageKey, JSON.stringify(base)); } catch (e) { dropStored(); }
  }
  function dropStored() { try { localStorage.removeItem(o.storageKey); } catch (e) {} }

  // One at a time, so a send and a fetch can't cross over.
  function inTurn(job) {
    var run = queue.then(job);
    queue = run.catch(function () {});
    return run;
  }
  function checkUser(uid) { if (o.userId() !== uid) throw new Error("signed out"); }

  async function fetchRow(uid) {
    var res = await o.client().from(o.table).select(o.columns.concat(["updated_at", "updated_by"]).join(",")).eq("user_id", uid).maybeSingle();
    if (res.error) throw res.error;
    checkUser(uid);
    return res.data || null;
  }

  // The account has moved on: combine it with what's on this device.
  // Returns true if there's something left to send.
  function combine(uid, row) {
    var theirs = o.clean(row), mine = copyData(o.read()), note = o.pending(uid), conflicts = [];
    // If the reply to one of our own saves was lost, that save is the starting point.
    var ours = row.updated_by === o.clientId() && unanswered.indexOf(syncTime(row.updated_at)) !== -1;
    var start = ours ? theirs : base ? o.clean(base.content) : undefined;
    var other = copyData(theirs);
    if (o.prepare) o.prepare(start, mine, other);
    var merged = o.clean(copyData(mergeData(start, mine, other, {
      mineWins: (note ? note.at : Date.now()) >= syncTime(row.updated_at),
      onConflict: function (path) { conflicts.push(path); }
    })));
    o.apply(merged, { combined: true, changed: !sameData(merged, o.read()), conflicts: conflicts });
    setBase(uid, row.updated_at, theirs);
    o.rebased(uid);
    return !sameData(merged, theirs);
  }

  // Send what's saved on this device, combining first if the account changed.
  function push() {
    var uid = o.userId();
    return inTurn(async function () {
      checkUser(uid);
      if (savingPaused()) throw new Error("the other side is in charge"); // js/standby.js: kept here until it isn't
      loadBase(uid);
      for (var tries = 0; tries < 6; tries++) {
        var content, res;
        if (!base) {
          var row = await fetchRow(uid);
          if (row) { if (!combine(uid, row)) return; }
        }
        content = copyData(o.read());
        var sentAt = new Date().toISOString();
        unanswered.push(syncTime(sentAt));
        var body = Object.assign({ updated_by: o.clientId(), updated_at: sentAt }, content);
        if (base) {
          res = await o.client().from(o.table).update(body).eq("user_id", uid).eq("updated_at", base.version).select("updated_at");
        } else {
          res = await o.client().from(o.table).insert(Object.assign({ user_id: uid }, body)).select("updated_at");
        }
        if (res.error && res.error.code !== "23505") throw res.error; // 23505: another device made the row first
        checkUser(uid);
        if (res.data && res.data.length) { setBase(uid, res.data[0].updated_at, content); unanswered = []; return; }
        // Not our version any more: get the newer one and go round again.
        var newer = await fetchRow(uid);
        if (newer) { if (!combine(uid, newer)) return; } else base = null;
      }
      throw new Error("the account is busy");
    });
  }

  // Take the account's copy. Returns { row, changed }, or null if there's no
  // row yet. Changes waiting to be sent are left alone (push combines them).
  function pull() {
    var uid = o.userId();
    return inTurn(async function () {
      checkUser(uid);
      loadBase(uid);
      var row = await fetchRow(uid);
      if (!row) return null;
      if (o.pending(uid)) return { row: row, changed: false };
      var content = o.clean(row), changed = !sameData(content, o.read());
      o.apply(content, { combined: false, changed: changed, conflicts: [] });
      setBase(uid, row.updated_at, content);
      return { row: row, changed: changed };
    });
  }

  // Forget everything (used on logging out).
  function reset() { base = null; baseUid = null; unanswered = []; }

  return {
    push: push, pull: pull, dropStored: dropStored, reset: reset,
    version: function (uid) { loadBase(uid); return base ? base.version : null; }
  };
}
