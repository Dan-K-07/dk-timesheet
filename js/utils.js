"use strict";

/* ============ Utilities ============ */
function uid() { return "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function pad2(n) { return (n < 10 ? "0" : "") + n; }

function toMinutes(hhmm) {
  if (!hhmm) return null;
  var parts = hhmm.split(":");
  if (parts.length < 2) return null;
  var h = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function computeHours(entry) {
  var s = toMinutes(entry.start), e = toMinutes(entry.end);
  if (s === null || e === null) return null;
  var diff = ((e - s) % 1440 + 1440) % 1440;
  return (diff + clockChangeMinutes(entry.date, s, s + diff)) / 60;
}
/* UK clock changes. Dan's rule: always paid for the hours actually worked, so
   a shift across 01:00-02:00 on the night is an hour shorter in March and an
   hour longer in October. Worked out from the date, not the device's time zone. */
// -1 if the clocks go forward on this date, 1 if they go back, otherwise 0.
function clockChangeOn(iso) {
  var m = /^(\d{4})-(03|10)-(\d\d)$/.exec(iso || "");
  if (!m || +m[3] < 25 || new Date(iso + "T00:00:00Z").getUTCDay() !== 0) return 0;
  return m[2] === "03" ? -1 : 1;
}
// Minutes to add to a shift running from "from" to "to" (minutes after
// midnight on its start date; past 1440 is the next day).
function clockChangeMinutes(iso, from, to) {
  if (!iso) return 0;
  var next = new Date(iso + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  var total = 0;
  [iso, isNaN(next) ? "" : next.toISOString().slice(0, 10)].forEach(function (day, i) {
    var change = clockChangeOn(day), one = i * 1440 + 60, two = one + 60;
    // March: 01:00-02:00 never happens, so none of it counts.
    if (change < 0) total -= Math.max(0, Math.min(to, two) - Math.max(from, one));
    // October: 01:00-02:00 happens twice. A time typed inside it means the first.
    if (change > 0 && from < two && to >= two) total += 60;
  });
  return total;
}
// Why the hours differ from the times typed in, or "".
function clockChangeNote(entry) {
  var s = toMinutes(entry.start), e = toMinutes(entry.end);
  if (s === null || e === null) return "";
  var mins = clockChangeMinutes(entry.date, s, s + ((e - s) % 1440 + 1440) % 1440);
  if (!mins) return "";
  var by = Math.abs(mins) === 60 ? "1 hour" : Math.abs(mins) + " minutes";
  return "Clocks go " + (mins < 0 ? "forward" : "back") + " during this shift, so it's " + by + (mins < 0 ? " less" : " more") + " than the times show.";
}
// Dan's rule: a Holiday (or Bank Holiday) with no times counts as a paid
// 8-hour day if it's dated before 2025. From 2025 times are always entered, so none means no pay.
var OLD_HOLIDAY_HOURS = 8, OLD_HOLIDAY_BEFORE = "2025-01-01";
function isHoliday(entry) { return entry.type === "Holiday" || entry.type === "Bank Holiday"; }
function isOldBlankHoliday(entry) {
  return isHoliday(entry) && !entry.start && !entry.end && !!entry.date && entry.date < OLD_HOLIDAY_BEFORE;
}
function computeHoursWorked(entry) {
  if (isOldBlankHoliday(entry)) return OLD_HOLIDAY_HOURS;
  var h = computeHours(entry);
  if (h === null) return null;
  var brk = parseFloat(entry.breakHrs);
  if (isNaN(brk)) brk = 0;
  return h - brk;
}
// True when the break is longer than the shift, which would give minus pay.
function breakTooLong(entry) {
  var h = computeHours(entry), brk = parseFloat(entry.breakHrs);
  return h !== null && brk > h;
}
// Pay for the day. Overtime hours banked as TOIL aren't paid now - they're
// paid when you take them off (a TOIL day, paid like a holiday).
function computePay(entry) {
  var hw = computeHoursWorked(entry);
  var rate = parseFloat(entry.rate);
  if (hw === null || isNaN(rate)) return null;
  return (hw - toilBanked(entry)) * rate;
}

/* ---- Overtime & TOIL (time off in lieu) ---- */
// Your normal working day (hours worked, after breaks), from Settings. 0 = overtime not tracked.
function normalDayHours() { var n = parseFloat(state.settings && state.settings.dailyHours); return n > 0 ? n : 0; }
function isWorkDay(entry) { return entry.type === "Warehouse" || entry.type === "On Site"; }
// "day": all work entries on a date are added up (a split day of 5 + 5 hrs
// is 2 hrs over an 8-hour day). "entry": each entry is counted on its own.
function overtimeMode() { return state.settings && state.settings.overtimeMode === "entry" ? "entry" : "day"; }
// Work entries per date, built once per redraw (reset by render() and save()).
var workByDateCache = null;
function workEntriesOn(date) {
  if (!workByDateCache) {
    workByDateCache = {};
    state.entries.forEach(function (e) { if (e.date && isWorkDay(e)) (workByDateCache[e.date] = workByDateCache[e.date] || []).push(e); });
  }
  return workByDateCache[date] || [];
}
function shiftOrder(a, b) { return (a.start || "") < (b.start || "") ? -1 : (a.start || "") > (b.start || "") ? 1 : String(a.id || "") < String(b.id || "") ? -1 : 1; }
/* Days where every hour is overtime (no normal 8-hour day to fill first):
   Saturdays, Sundays and bank holidays. Returns why, or "" on a normal day. */
function allOvertimeDay(iso) {
  if (!iso) return "";
  var bh = typeof bankHolidayOn === "function" ? bankHolidayOn(iso) : null;
  if (bh) return "Bank holiday (" + bh.name + ")";
  var dow = new Date(iso + "T12:00:00").getDay();
  return dow === 6 ? "Saturday" : dow === 0 ? "Sunday" : "";
}
function dayBefore(iso) {
  var d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() - 1);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function endsAtMidnight(e) { return e.end === "00:00" || e.end === "23:59" || e.end === "24:00"; }
/* A long shift that runs past midnight is logged as two entries (e.g. Mon
   15:00-00:00 and Tue 00:00-17:00). The second part "carries on from the day
   before": it gets no 8-hour allowance of its own, so all of it is overtime.
   Spotted automatically (starts 00:00, the day before ended at midnight);
   entry.cont = "yes"/"no" when you've ticked or unticked it yourself. */
function autoContinues(entry) {
  if (!entry.date || entry.start !== "00:00" || !isWorkDay(entry)) return false;
  return workEntriesOn(dayBefore(entry.date)).some(function (p) { return p.id !== entry.id && endsAtMidnight(p); });
}
function continuesShift(entry) {
  if (!isWorkDay(entry)) return false;
  if (entry.cont === "yes") return true;
  if (entry.cont === "no") return false;
  return autoContinues(entry);
}
// The whole day's overtime, counting this entry as it is now (it may be
// the entry form's unsaved values, so it replaces its saved copy).
// Continuation shifts are all overtime; the rest of the day's hours are
// overtime past your normal day (or all of them on a weekend/bank holiday).
function dayOvertime(entry) {
  var day = normalDayHours();
  if (!day || !entry.date) return { total: 0, over: 0, shifts: [], why: "" };
  var shifts = workEntriesOn(entry.date).filter(function (e) { return !entry.id || e.id !== entry.id; });
  if (isWorkDay(entry)) shifts = shifts.concat([entry]);
  shifts.sort(shiftOrder);
  var why = allOvertimeDay(entry.date), total = 0, normal = 0;
  shifts.forEach(function (e) {
    var h = computeHoursWorked(e); h = h === null ? 0 : Math.max(0, h);
    total += h; if (!continuesShift(e)) normal += h;
  });
  var over = (total - normal) + Math.max(0, normal - (why ? 0 : day));
  return { total: total, over: Math.round(over * 100) / 100, shifts: shifts, why: why };
}
// Hours worked beyond your normal day, on a Warehouse or On Site day.
// Per day: a continuation shift's own hours are its overtime; the rest of
// the day's overtime goes on the last shift first, then earlier ones.
function computeOvertime(entry) {
  var hw = computeHoursWorked(entry), day = normalDayHours();
  if (!isWorkDay(entry) || hw === null || !day) return 0;
  hw = Math.max(0, hw);
  if (overtimeMode() === "entry") {
    var allow = allOvertimeDay(entry.date) || continuesShift(entry) ? 0 : day;
    return Math.max(0, Math.round((hw - allow) * 100) / 100);
  }
  var d = dayOvertime(entry), rest = d.over, i, s, h;
  for (i = 0; i < d.shifts.length; i++) {
    s = d.shifts[i];
    if (!continuesShift(s)) continue;
    h = Math.max(0, computeHoursWorked(s) || 0);
    if (s === entry) return Math.round(Math.min(rest, h) * 100) / 100;
    rest -= Math.min(rest, h);
  }
  for (i = d.shifts.length - 1; i >= 0; i--) {
    s = d.shifts[i];
    if (continuesShift(s)) continue;
    h = Math.max(0, computeHoursWorked(s) || 0);
    if (s === entry) return Math.round(Math.min(rest, h) * 100) / 100;
    rest -= Math.min(rest, h);
  }
  return 0;
}
// Why this shift's hours count as overtime from the first hour, or "".
function overtimeReason(entry) {
  if (!isWorkDay(entry)) return "";
  if (continuesShift(entry)) return "Carries on from the day before";
  return allOvertimeDay(entry.date);
}
// Overtime hours you chose to bank as TOIL on this entry (never more than you worked).
function toilBanked(entry) {
  var t = parseFloat(entry.toilHrs), hw = computeHoursWorked(entry);
  if (isNaN(t) || t <= 0 || !isWorkDay(entry)) return 0;
  return hw === null ? 0 : Math.min(t, Math.max(0, hw));
}
// Overtime hours banked as TOIL can't be more than the overtime there is now.
// Trims this entry's if they are, and returns true if it did.
function trimBankedToil(entry) {
  var banked = parseFloat(entry.toilHrs);
  if (isNaN(banked) || banked <= 0) { entry.toilHrs = ""; return false; }
  var ot = computeOvertime(entry);
  if (banked <= ot) return false;
  entry.toilHrs = ot ? String(ot) : "";
  return true;
}
// TOIL used by a TOIL day: its hours, or a normal day if no times are entered.
function toilUsed(entry) {
  if (entry.type !== "TOIL") return 0;
  var hw = computeHoursWorked(entry);
  return hw !== null ? Math.max(0, hw) : normalDayHours();
}
function toilTotals(entries) {
  var earned = 0, used = 0;
  (entries || state.entries).forEach(function (e) { earned += toilBanked(e); used += toilUsed(e); });
  return { earned: earned, used: used, balance: earned - used };
}
// Settings: does TOIL left on 31 December (or taken beyond what was banked) roll into the next year?
function toilCarriesOver() { return !!(state.settings && state.settings.toilCarryOver === true); }
// The entries that count towards the TOIL balance in a year: every entry if
// TOIL carries over, otherwise only that year's (each 1 January starts at 0).
function toilYearEntries(year, entries) {
  entries = entries || state.entries;
  return toilCarriesOver() ? entries : entries.filter(function (e) { return String(e.date || "").slice(0, 4) === String(year); });
}

// Hours shown as hh:mm: 8.5 -> "08:30", 0.5 -> "00:30", 3966.82 -> "3966:49".
// (Hours are still stored as decimals, so pay and overtime maths don't change.)
function fmtHours(n) {
  if (n === null || n === undefined || n === "" || isNaN(n)) return "\u2014";
  var mins = Math.round(Math.abs(n) * 60);
  return (n < 0 && mins ? "\u2212" : "") + pad2(Math.floor(mins / 60)) + ":" + pad2(mins % 60);
}
function fmtHoursFixed(n) { return fmtHours(n); }
// A plain number of hours, for "an 8-hour day" / "1 day = 7.5 hrs".
function fmtHrsNum(n) { return (Math.round(n * 100) / 100).toString(); }
// A length of time typed in a box: "00:30", "1:15", "0.5" (hours), or -
// for breaks only - a bare number over 12 is minutes ("30" = 30 mins).
// Returns decimal hours as a string for storing, "" if blank or not readable.
function parseDuration(v, minutesIfBig) {
  v = String(v === null || v === undefined ? "" : v).trim();
  if (!v) return "";
  var m = /^(\d+):(\d{1,2})$/.exec(v), n;
  if (m) n = parseInt(m[1], 10) + parseInt(m[2], 10) / 60;
  else {
    n = parseFloat(v.replace(",", "."));
    if (isNaN(n) || n < 0) return "";
    if (minutesIfBig && n > 12) n = n / 60;
  }
  return String(Math.round(n * 10000) / 10000);
}
// What goes in a duration box: "00:30", or "" if nothing is set.
function durationBox(v) { var n = parseFloat(v); return v === "" || v === null || v === undefined || isNaN(n) ? "" : fmtHours(n); }
// "£57,166.09" - commas every three digits; a minus goes in front ("-£12.00").
function fmtPay(n) {
  if (n === null || isNaN(n)) return "\u2014";
  var r = Math.round(n * 100) / 100;
  return (r < 0 ? "-" : "") + "\u00A3" + Math.abs(r).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function fmtDate(iso) {
  if (!iso) return "\u2014";
  var d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return dateFormatById(state.settings.dateFormat).fmt(d);
}
function monthKey(iso) {
  if (!iso) return null;
  return iso.slice(0, 7); // YYYY-MM
}
function monthLabel(key) {
  var parts = key.split("-");
  return MONTH_NAMES[parseInt(parts[1], 10) - 1] + " " + parts[0];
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
  toast._t = setTimeout(function () { t.classList.remove("show"); }, ms || 2400);
}

function isSelected(id) { return !!state.selectedIds[id]; }
function toggleSelected(id) {
  if (state.selectedIds[id]) delete state.selectedIds[id];
  else state.selectedIds[id] = true;
}
// The ticked entries that match All Data's filters, on any page. Ticked ones a
// filter hides are left out, so Edit and Delete selected can't touch them.
function selectedShownIds() { return filteredEntries().map(function (e) { return e.id; }).filter(isSelected); }
function clearSelection() { state.selectedIds = {}; }
