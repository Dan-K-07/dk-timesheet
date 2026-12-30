"use strict";

/* ============ Derived data ============ */
function sortedEntries() {
  var arr = state.entries.slice();
  arr.sort(function (a, b) {
    if (a.date === b.date) return 0;
    return a.date < b.date ? -1 : 1;
  });
  if (state.sortDir === "desc") arr.reverse();
  return arr;
}
/* With every type ticked nothing is left out, the same as none ticked, so
   entries with no type still show. */
function typeFilterOn() { return state.filterTypes.length > 0 && state.filterTypes.length < TYPES.length; }
function filteredEntries() {
  var byType = typeFilterOn();
  return sortedEntries().filter(function (e) {
    if (byType && state.filterTypes.indexOf(e.type) === -1) return false;
    if (state.filterMonth && monthKey(e.date) !== state.filterMonth) return false;
    return true;
  });
}
/* All Data shows LOG_PAGE_DAYS days per page. It counts days (dates), not
   entries, so a day with two entries is never split across two pages. */
var LOG_PAGE_DAYS = 62;
function logPages(entries) {
  var pages = [], dates = 0, last = null;
  entries.forEach(function (e) {
    if (e.date !== last) {
      if (dates % LOG_PAGE_DAYS === 0) pages.push([]);
      dates++; last = e.date;
    }
    pages[pages.length - 1].push(e);
  });
  return pages;
}
// The page showing now (state.logPage, kept within range).
function logPageEntries() {
  var pages = logPages(filteredEntries());
  if (state.logPage >= pages.length) state.logPage = Math.max(0, pages.length - 1);
  if (state.logPage < 0) state.logPage = 0;
  return pages[state.logPage] || [];
}
// Turns to the page that has this entry on it (e.g. after adding one).
function showLogPageFor(id) {
  var pages = logPages(filteredEntries());
  for (var i = 0; i < pages.length; i++) {
    if (pages[i].some(function (e) { return e.id === id; })) { state.logPage = i; return; }
  }
}
function monthOptions() {
  var keys = {};
  state.entries.forEach(function (e) { if (e.date) keys[monthKey(e.date)] = true; });
  return Object.keys(keys).sort();
}
function inSummaryRange(e) {
  if (!e.date) return false;
  if (state.summaryFrom && e.date < state.summaryFrom) return false;
  if (state.summaryTo && e.date > state.summaryTo) return false;
  return true;
}
/* The date ranges behind the Summary page's buttons, both ends included. */
function summaryRange(name) {
  var p = isoParts(todayIso()), y = p[0], m = p[1];
  function months(year, first, last) { // day 0 of the next month is the last day of this one
    return { from: year + "-" + pad2(first) + "-01", to: year + "-" + pad2(last) + "-" + pad2(new Date(year, last, 0).getDate()) };
  }
  if (name === "all") return { from: "", to: "" };
  if (name === "month") return months(y, m, m);
  // Quarters are Jan-Mar, Apr-Jun, Jul-Sep and Oct-Dec. "end" is the last month of the one before this.
  var end = Math.floor((m - 1) / 3) * 3;
  if (name === "quarter") return months(y, end + 1, end + 3);
  if (name === "lastQuarter") {
    return end ? months(y, end - 2, end) : months(y - 1, 10, 12);
  }
  return months(y, 1, 12);
}
/* Summary shows this year until another range is picked. Worked out each time
   the page is drawn, so a page left open moves on with the date. */
function updateSummaryRange() {
  if (state.summaryPicked === "custom") return;
  var range = summaryRange(state.summaryPicked || "year");
  state.summaryFrom = range.from; state.summaryTo = range.to;
}
function summaryEntries() {
  if (!state.summaryFrom && !state.summaryTo) return state.entries;
  return state.entries.filter(inSummaryRange);
}
/* Makes the same change to several entries. Nothing is changed if it would
   leave a break longer than its shift (badBreaks: those dates). TOIL banked
   on them is cut if there's now less overtime (trimmed: those dates). */
function applyBulkEdit(ids, patch) {
  var picked = state.entries.filter(function (e) { return ids.indexOf(e.id) !== -1; });
  var changesHours = ["type", "start", "end", "breakHrs"].some(function (k) { return k in patch; });
  var result = { badBreaks: [], trimmed: [] };
  if (changesHours) result.badBreaks = picked.filter(function (e) { return breakTooLong(Object.assign({}, e, patch)); }).map(function (e) { return e.date; });
  if (result.badBreaks.length) return result;
  picked.forEach(function (e) { Object.assign(e, patch); });
  workByDateCache = null;
  if (changesHours) result.trimmed = picked.filter(trimBankedToil).map(function (e) { return e.date; });
  return result;
}
// "Mon 5 Jan 2026, Tue 6 Jan 2026 and 4 more"
function listDates(dates) {
  return dates.slice(0, 3).map(fmtDate).join(", ") + (dates.length > 3 ? " and " + (dates.length - 3) + " more" : "");
}
function aggregateByMonth() {
  var map = {};
  summaryEntries().forEach(function (e) {
    var k = monthKey(e.date);
    if (!k) return;
    if (!map[k]) map[k] = { hours: 0, pay: 0, hasHours: false, hasPay: false };
    var hw = computeHoursWorked(e), pay = computePay(e);
    if (hw !== null) { map[k].hours += hw; map[k].hasHours = true; }
    if (pay !== null) { map[k].pay += pay; map[k].hasPay = true; }
  });
  return map;
}
