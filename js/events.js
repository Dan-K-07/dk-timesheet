"use strict";

/* ============ Events ============ */
function attachGateEvents() {
  var form = document.getElementById("authForm");
  var val = function (id) { var el = document.getElementById(id); return el ? el.value : ""; };
  if (form) {
    var first = form.querySelector("input");
    if (first) first.focus();
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (state.authBusy) return;
      var mode = form.getAttribute("data-mode");
      if (mode === "forgot") sendPasswordReset(val("authEmail"));
      else if (mode === "reset") setNewPassword(val("authNewPassword"), val("authConfirmPassword"));
      else signIn(val("authEmail"), val("authPassword"));
    });
  }
  focusLoginCode();
  bindIf("authForgot", "click", function () {
    state.authMode = "forgot"; state.authError = ""; state.authInfo = ""; render();
  });
  bindIf("authBack", "click", function () {
    state.authMode = "login"; state.authError = ""; state.authInfo = "";
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    render();
  });
}

/* ---------- Moving between pages ----------
   Each page has its own address (#/log, #/leave...), so the browser's Back
   button goes to the page before, and refreshing stays where you are. */
function pageFromAddress() {
  var key = (location.hash.match(/^#\/(\w+)$/) || [])[1];
  return NAV_TABS.some(function (t) { return t.key === key; }) ? key : "";
}
// Returns false, and stays put, if a form has changes that would be lost.
function openPage(tab) {
  if (tab === state.tab) return true;
  if (formInTheWay()) return false;
  state.tab = tab;
  try { history.pushState(null, "", "#/" + tab); } catch (e) {}
  return true;
}
function formInTheWay() {
  if (!openFormChanged()) return false;
  toast("Save or cancel the open form first.");
  var form = document.querySelector(".entry-form");
  if (form) form.scrollIntoView({ block: "center" });
  return true;
}
window.addEventListener("popstate", function () {
  if (!state.authed) return;
  var tab = pageFromAddress() || "summary";
  if (tab === state.tab) return;
  // Back, with a form part filled in: put the address back and keep the form.
  if (formInTheWay()) { try { history.pushState(null, "", "#/" + state.tab); } catch (e) {} return; }
  state.tab = tab;
  state.navOpen = false;
  render();
  window.scrollTo(0, 0);
});
/* These redraw All Data, which would clear a form you're part way through. */
var CLEARS_FORM = "[data-edit], [data-copy], [data-log-page], [data-goto-docs], .row-check, #selectAllChk, #addBtn, #addShiftBtn, #sortBtn, " +
  "#addExpenseBtn, [data-exp-edit], [data-exp-toggle], [data-exp-mode]";
document.addEventListener("click", function (ev) {
  var el = ev.target.closest && ev.target.closest(CLEARS_FORM);
  if (el && formInTheWay()) { ev.preventDefault(); ev.stopPropagation(); }
}, true);
document.addEventListener("change", function (ev) {
  var el = ev.target;
  if (!el.matches || !el.matches("#filterMonth, #typeFilter input, #expYearSelect") || !formInTheWay()) return;
  ev.stopPropagation();
  if (el.type === "checkbox") { el.checked = el.defaultChecked; return; }
  for (var i = 0, at = 0; i < el.options.length; i++) if (el.options[i].defaultSelected) at = i;
  el.selectedIndex = at;
}, true);
/* Enter saves, from any box in an entry, expense or copy form (same as the
   popups in Jobs). A held-down key is ignored, so the Enter that opens a form
   can't also save it. */
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Enter" || ev.repeat || ev.isComposing || ev.shiftKey || ev.altKey) return;
  var box = ev.target, form = box.closest && box.closest(".entry-form");
  if (!form || !box.matches("input, select")) return;
  var save = form.querySelector("#saveEntry, #saveExpense, #copySave");
  if (!save) return;
  ev.preventDefault();
  // A date or time only part typed reads as empty, so it would save as blank.
  var part = Array.prototype.filter.call(form.querySelectorAll("input"), function (i) { return i.validity.badInput; })[0];
  if (part) { toast("Finish or clear this box first."); part.focus(); return; }
  save.click();
});
// The phone's More menu. Slides over the page without redrawing it.
function setNavOpen(open) {
  if (state.navOpen === open) return;
  state.navOpen = open;
  var shell = document.querySelector(".shell"), btn = document.getElementById("navOpenBtn");
  if (shell) shell.classList.toggle("nav-open", open);
  if (!btn) return;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) { var on = document.querySelector(".sidebar .nav-link.active"); if (on) on.focus({ preventScroll: true }); } else btn.focus({ preventScroll: true });
}
document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && state.navOpen) setNavOpen(false); });
/* The Type filter on All Data. It stays open while boxes are ticked, and
   closes on Escape or when you click or tab to anything else. */
function setTypeMenuOpen(open) {
  state.typeMenuOpen = open;
  var btn = document.getElementById("typeFilterBtn"), menu = document.getElementById("typeMenu");
  if (!btn) return;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  menu.hidden = !open;
}
["click", "focusin"].forEach(function (type) {
  document.addEventListener(type, function (ev) {
    if (state.typeMenuOpen && !(ev.target.closest && ev.target.closest("#typeFilter"))) setTypeMenuOpen(false);
  }, true);
});
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Escape" || !state.typeMenuOpen) return;
  setTypeMenuOpen(false);
  var btn = document.getElementById("typeFilterBtn");
  if (btn) btn.focus({ preventScroll: true });
});

function attachEvents() {
  bindIf("themeToggle", "click", toggleTheme);

  bindIf("logoutBtn", "click", function () {
    var msg = "Log out? Your data is taken off this browser and comes back when you log in again.";
    if (hasUnsynced()) msg += "\n\nSome changes haven't synced yet. They'll be sent first. If that doesn't work, they're kept in this browser and sent the next time you log in here.";
    if (confirm(msg)) logout();
  });

  document.querySelectorAll("[data-tab]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      setNavOpen(false);
      if (openPage(btn.getAttribute("data-tab"))) { render(); window.scrollTo(0, 0); }
    });
  });
  bindIf("navOpenBtn", "click", function () { setNavOpen(true); });
  bindIf("navScrim", "click", function () { setNavOpen(false); });
  attachSettingsEvents();
  attachExpenseEvents();
  attachLeaveEvents();

  bindIf("addBtn", "click", function () { state.adding = true; state.editingId = null; state.copyingId = null; render(); scrollToForm(); });
  bindIf("toolsBtn", "click", function () {
    var open = document.getElementById("tools").classList.toggle("open");
    document.getElementById("toolsBtn").setAttribute("aria-expanded", open ? "true" : "false");
  });
  bindIf("addShiftBtn", "click", function () {
    openPage("log"); state.adding = true; state.editingId = state.copyingId = null;
    render(); window.scrollTo(0, 0); scrollToForm();
  });
  bindIf("emptyAdd", "click", function () { openPage("log"); state.adding = true; render(); scrollToForm(); });
  bindIf("emptyImport", "click", function () { document.getElementById("fileInput").click(); });
  bindIf("importBtn", "click", function () { document.getElementById("fileInput").click(); });
  bindIf("templateBtn", "click", function () { withXLSX(downloadImportTemplate); });
  bindIf("emptyTemplate", "click", function () { withXLSX(downloadImportTemplate); });
  bindIf("exportCsvBtn", "click", exportCSV);
  bindIf("exportXlsxBtn", "click", function () { withXLSX(exportXLSX); });
  bindIf("sortBtn", "click", function () { state.sortDir = state.sortDir === "asc" ? "desc" : "asc"; state.logPage = 0; render(); });
  bindIf("filterMonth", "change", function (ev) { state.filterMonth = ev.target.value; state.logPage = 0; render(); });
  bindIf("typeFilterBtn", "click", function () { setTypeMenuOpen(!state.typeMenuOpen); });
  bindIf("typeAll", "change", function () { state.filterTypes = []; state.logPage = 0; render(); });
  document.querySelectorAll("[data-type-filter]").forEach(function (box) {
    box.addEventListener("change", function () {
      var type = box.getAttribute("data-type-filter");
      state.filterTypes = TYPES.filter(function (t) { return t === type ? box.checked : state.filterTypes.indexOf(t) !== -1; });
      state.logPage = 0;
      render();
    });
  });
  document.querySelectorAll("[data-log-page]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var fromBottom = !!btn.closest(".log-pager:not(.log-pager-top)");
      state.logPage = parseInt(btn.getAttribute("data-log-page"), 10) || 0;
      state.editingId = null;
      render();
      // From the buttons under the table, go back up to the top of the new page.
      var t = document.getElementById("logTable");
      if (fromBottom && t && t.scrollIntoView) t.scrollIntoView({ block: "start" });
    });
  });
  bindIf("cancelEntry", "click", function () { state.adding = false; state.editingId = null; render(); });

  bindIf("sumFrom", "change", function (ev) { state.summaryPicked = "custom"; state.summaryFrom = ev.target.value; render(); });
  bindIf("sumTo", "change", function (ev) { state.summaryPicked = "custom"; state.summaryTo = ev.target.value; render(); });
  bindIf("sumClear", "click", function () { state.summaryPicked = ""; render(); });
  document.querySelectorAll("[data-preset]").forEach(function (btn) {
    btn.addEventListener("click", function () { applyPreset(btn.getAttribute("data-preset")); });
  });

  var saveBtn = document.getElementById("saveEntry");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    var vals = readFormValues();
    if (!vals.date) { toast("Pick a date before saving."); return; }
    if (breakTooLong(vals)) { toast("The break is longer than the shift. Check the times and the break.", 5000); return; }
    // TOIL can only be banked from overtime on a work day, and no more than the overtime.
    var trimmed = trimBankedToil(vals);
    var existingId = saveBtn.getAttribute("data-existing-id");
    delete vals.id;
    if (vals.rate !== "") saveRate(vals.rate);
    if (existingId) {
      var idx = state.entries.findIndex(function (x) { return x.id === existingId; });
      if (idx !== -1) state.entries[idx] = Object.assign({}, state.entries[idx], vals);
      state.editingId = null;
    } else {
      vals.id = uid();
      state.entries.push(vals);
      state.adding = false;
      showLogPageFor(vals.id);
    }
    save();
    render();
    toast(trimmed ? "Saved. " + (vals.toilHrs ? "TOIL cut to the " + fmtHours(vals.toilHrs) + " of overtime." : "No overtime left, so no TOIL is banked.") : "Saved.", trimmed ? 5000 : 0);
  });

  var contBox = document.getElementById("f_cont");
  if (contBox) contBox.addEventListener("change", function () { contBox.dataset.touched = "1"; updatePreview(); });
  ["f_date","f_start","f_end","f_break","f_rate","f_type","f_toil"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", updatePreview);
    el.addEventListener("change", updatePreview);
  });
  bindIf("toilNone", "click", function () { document.getElementById("f_toil").value = ""; updatePreview(); });
  bindIf("toilAll", "click", function () { document.getElementById("f_toil").value = fmtHours(computeOvertime(readFormValues())); updatePreview(); });
  if (document.getElementById("toilRow")) updatePreview();

  document.querySelectorAll("[data-edit]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.editingId = btn.getAttribute("data-edit");
      state.adding = false;
      state.copyingId = null;
      render();
    });
  });
  // On a phone, tapping a day's card opens it too. Not while another form has
  // unsaved changes, so a stray tap can't lose them.
  document.querySelectorAll(".day-row").forEach(function (row) {
    row.addEventListener("click", function (ev) {
      if (!window.matchMedia("(max-width: 767px)").matches || ev.target.closest("button, input, a")) return;
      row.querySelector("[data-edit]").click();
    });
  });
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () { openCopy(btn.getAttribute("data-copy")); });
  });
  bindIf("bulkCopy", "click", function () { var ids = Object.keys(state.selectedIds); if (ids.length === 1) openCopy(ids[0]); });
  attachCopyEvents();

  document.querySelectorAll("[data-delete]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-delete");
      if (!confirm("Delete this entry? This can't be undone.")) return;
      state.entries = state.entries.filter(function (x) { return x.id !== id; });
      delete state.selectedIds[id];
      state.editingId = null;
      save();
      render();
      toast("Entry deleted.");
    });
  });

  bindIf("selectAllChk", "change", function (ev) {
    var visible = logPageEntries(); // only the days on this page
    if (ev.target.checked) visible.forEach(function (e) { state.selectedIds[e.id] = true; });
    else visible.forEach(function (e) { delete state.selectedIds[e.id]; });
    render();
  });
  document.querySelectorAll(".row-check").forEach(function (chk) {
    chk.addEventListener("change", function () {
      toggleSelected(chk.getAttribute("data-id"));
      render();
    });
  });
  bindIf("bulkClear", "click", function () { clearSelection(); render(); });
  bindIf("bulkDelete", "click", function () {
    var ids = Object.keys(state.selectedIds);
    if (!ids.length) return;
    if (!confirm("Delete " + ids.length + " selected entr" + (ids.length === 1 ? "y" : "ies") + "? This can't be undone.")) return;
    state.entries = state.entries.filter(function (e) { return !state.selectedIds[e.id]; });
    clearSelection();
    save();
    render();
    toast("Deleted " + ids.length + " entr" + (ids.length === 1 ? "y" : "ies") + ".");
  });
  document.querySelectorAll("[data-calc-mode]").forEach(function (btn) {
    btn.addEventListener("click", function () { state.calcMode = btn.getAttribute("data-calc-mode"); render(); });
  });
  ["calcGross", "calcRegion", "calcPensionPct", "calcPensionMethod", "calcLoanPlan", "calcTaxCode"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    var handler = function () { if (state.calcMode === "monthly") updateMonthlyResults(); else updateCalcResults(); };
    el.addEventListener("input", handler);
    el.addEventListener("change", handler);
  });
  bindIf("calcUseSummary", "click", function () {
    var total = summaryStats().totalPay;
    var grossInput = document.getElementById("calcGross");
    if (grossInput) grossInput.value = total.toFixed(2);
    updateCalcResults();
  });

  bindIf("docDateFilter", "change", function (ev) { state.docFilterDate = ev.target.value; render(); });
  bindIf("docUploadBtn", "click", function () {
    var fileInput = document.getElementById("docFile");
    var file = fileInput && fileInput.files[0];
    if (!file) { toast("Choose a file first."); return; }
    var date = document.getElementById("docDate").value;
    var label = document.getElementById("docLabel").value;
    uploadDocument(file, date, label);
  });
  document.querySelectorAll("[data-doc-view]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-doc-view");
      var doc = state.documents.filter(function (d) { return d.id === id; })[0];
      if (doc) openDocument(doc);
    });
  });
  document.querySelectorAll("[data-doc-delete]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-doc-delete");
      var doc = state.documents.filter(function (d) { return d.id === id; })[0];
      if (doc) deleteDocument(doc);
    });
  });
  document.querySelectorAll("[data-goto-docs]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (!openPage("docs")) return;
      state.docFilterDate = btn.getAttribute("data-goto-docs");
      render();
    });
  });

  bindIf("bulkEditToggle", "click", function () { state.bulkEditOpen = !state.bulkEditOpen; render(); });
  document.querySelectorAll(".bulk-field-on").forEach(function (chk) {
    chk.addEventListener("change", function () {
      var input = document.getElementById(chk.id.replace(/_on$/, ""));
      if (input) input.disabled = !chk.checked;
    });
  });
  bindIf("bulkApplyFields", "click", function () {
    var ids = Object.keys(state.selectedIds);
    if (!ids.length) return;

    var fieldMap = [
      { on: "bulkType_on", input: "bulkType", key: "type", transform: function (v) { return v === "__clear__" ? "" : v; } },
      { on: "bulkRate_on", input: "bulkRate", key: "rate" },
      { on: "bulkStart_on", input: "bulkStart", key: "start" },
      { on: "bulkEnd_on", input: "bulkEnd", key: "end" },
      { on: "bulkBreak_on", input: "bulkBreak", key: "breakHrs", transform: function (v) { return parseDuration(v, true); } },
      { on: "bulkNotes_on", input: "bulkNotes", key: "notes" }
    ];
    var changes = fieldMap.filter(function (f) {
      var onEl = document.getElementById(f.on);
      return onEl && onEl.checked;
    });
    if (!changes.length) { toast("Tick at least one field to change first."); return; }

    var patch = {};
    changes.forEach(function (f) {
      var raw = document.getElementById(f.input).value;
      patch[f.key] = f.transform ? f.transform(raw) : raw;
    });
    var result = applyBulkEdit(ids, patch);
    if (result.badBreaks.length) {
      toast("Nothing changed: the break would be longer than the shift on " + listDates(result.badBreaks) + ".", 7000);
      return;
    }
    clearSelection();
    state.bulkEditOpen = false;
    save();
    render();
    toast("Updated " + changes.length + " field" + (changes.length === 1 ? "" : "s") + " on " + ids.length + " entr" + (ids.length === 1 ? "y" : "ies") + "." +
      (result.trimmed.length ? " Banked TOIL was cut to match the overtime on " + listDates(result.trimmed) + "." : ""), result.trimmed.length ? 8000 : 0);
  });
}

/* ---------- Copy a shift to other days ---------- */
function openCopy(id) {
  state.copyingId = id; state.adding = false; state.editingId = null;
  render();
  setTimeout(function () {
    var f = document.getElementById("copyForm");
    if (f) f.scrollIntoView({ behavior: "smooth", block: "center" });
    var d = document.getElementById("c_from"); if (d) d.focus();
  }, 30);
}
// Works out which dates the copy will land on, from the panel's inputs.
function copyPlan() {
  var from = document.getElementById("c_from").value, to = document.getElementById("c_to").value;
  var skip = document.getElementById("c_skip").checked;
  var plan = { dates: [], skipped: [], error: "" };
  if (!from) { plan.error = "Pick the day to copy to."; return plan; }
  var dates = [from];
  if (to && to !== from) {
    if (to < from) { plan.error = "\u201cUntil\u201d is before the first day."; return plan; }
    var days = {};
    document.querySelectorAll(".copy-dow").forEach(function (c) { if (c.checked) days[c.value] = true; });
    dates = [];
    for (var d = from, n = 0; d <= to; d = addDaysIso(d, 1), n++) {
      if (n > 366) { plan.error = "That's more than a year \u2014 pick a shorter run of days."; return plan; }
      var dow = (new Date(d + "T00:00:00").getDay() + 6) % 7; // Mon = 0
      if (days[dow]) dates.push(d);
    }
  }
  var taken = {};
  state.entries.forEach(function (e) { if (e.date) taken[e.date] = true; });
  dates.forEach(function (d) { if (skip && taken[d]) plan.skipped.push(d); else plan.dates.push(d); });
  return plan;
}
function updateCopyPreview() {
  var box = document.getElementById("copyPreview"), btn = document.getElementById("copySave");
  if (!box) return;
  var to = document.getElementById("c_to").value, from = document.getElementById("c_from").value;
  document.getElementById("c_daysWrap").hidden = !(to && from && to > from);
  var plan = copyPlan(), n = plan.dates.length;
  var list = function (arr) {
    var shown = arr.slice(0, 8).map(fmtDate).join(", ");
    return shown + (arr.length > 8 ? " and " + (arr.length - 8) + " more" : "");
  };
  var html = plan.error ? escapeHtml(plan.error)
    : n ? "Adds <b>" + n + "</b> entr" + (n === 1 ? "y" : "ies") + ": " + escapeHtml(list(plan.dates))
    : "No days to add.";
  if (!plan.error && plan.skipped.length) html += "<br>Skipping " + plan.skipped.length + " day" + (plan.skipped.length === 1 ? "" : "s") + " that already " + (plan.skipped.length === 1 ? "has" : "have") + " an entry: " + escapeHtml(list(plan.skipped));
  box.innerHTML = html;
  btn.disabled = !!plan.error || !n;
  btn.textContent = n > 1 ? "Copy to " + n + " days" : "Copy";
}
function attachCopyEvents() {
  var form = document.getElementById("copyForm");
  if (!form) return;
  ["c_from", "c_to", "c_skip"].forEach(function (id) {
    var el = document.getElementById(id);
    el.addEventListener("input", updateCopyPreview);
    el.addEventListener("change", updateCopyPreview);
  });
  form.querySelectorAll(".copy-dow").forEach(function (c) { c.addEventListener("change", updateCopyPreview); });
  bindIf("copyCancel", "click", function () { state.copyingId = null; render(); });
  bindIf("copySave", "click", function () {
    var src = state.entries.filter(function (e) { return e.id === form.getAttribute("data-id"); })[0];
    var plan = copyPlan();
    if (!src || plan.error || !plan.dates.length) { toast(plan.error || "No days to add."); return; }
    var withNotes = document.getElementById("c_notes").checked;
    plan.dates.forEach(function (d) {
      state.entries.push({
        id: uid(), date: d, start: src.start || "", end: src.end || "", breakHrs: src.breakHrs === undefined ? "" : src.breakHrs,
        rate: src.rate === undefined ? "" : src.rate, type: src.type || "", notes: withNotes ? (src.notes || "") : ""
      });
    });
    state.copyingId = null;
    clearSelection();
    save();
    render();
    var n = plan.dates.length;
    toast(n === 1 ? "Copied to " + fmtDate(plan.dates[0]) + "." : "Copied to " + n + " days.");
  });
  updateCopyPreview();
}

function bindIf(id, evt, fn) {
  var el = document.getElementById(id);
  if (el) el.addEventListener(evt, fn);
}

function updatePreview() {
  if (render.busy || !document.getElementById("f_date")) return;
  var vals = readFormValues();
  var saveBtn = document.getElementById("saveEntry");
  updateToilRow(vals);
  var preview = document.getElementById("formPreview");
  if (preview) preview.innerHTML = formPreviewText(vals, saveBtn ? saveBtn.getAttribute("data-existing-id") : "");
}
// Overtime row in the entry form: only on work days that go over your normal day.
function updateToilRow(vals) {
  var contRow = document.getElementById("contRow"), contBox = document.getElementById("f_cont");
  if (contRow && contBox) {
    var showCont = isWorkDay(vals) && (vals.start === "00:00" || vals.cont === "yes");
    // Just appeared (start set to 00:00): tick it if it's spotted automatically.
    if (showCont && contRow.hidden && !contBox.dataset.touched) {
      var saved = contBox.getAttribute("data-saved");
      contBox.checked = saved === "yes" ? true : saved === "no" ? false : autoContinues(vals);
      vals.cont = saved === "yes" || saved === "no" ? saved : "";
    }
    contRow.hidden = !showCont;
    if (!showCont) { contBox.checked = false; vals.cont = ""; }
  }
  var row = document.getElementById("toilRow");
  if (!row) return;
  var ot = computeOvertime(vals), split = overtimeMode() === "day" && isWorkDay(vals) ? dayOvertime(vals) : null;
  var bank = row.querySelector(".toil-bank"), btns = row.querySelectorAll("#toilNone, #toilAll");
  // Per day, on an earlier shift of a split day: say where the overtime is.
  if (!ot && split && split.over && split.shifts.length > 1) {
    row.hidden = false;
    bank.hidden = true; btns.forEach(function (b) { b.hidden = true; });
    var last = split.shifts[split.shifts.length - 1];
    document.getElementById("toilInfo").innerHTML = 'This day comes to <b>' + fmtHours(split.total) + ' hrs</b> over ' + split.shifts.length + ' shifts \u2014 <b>' + fmtHours(split.over) + ' hrs</b> over your ' + fmtHrsNum(normalDayHours()) + '-hour day.';
    document.getElementById("toilSplit").textContent = "The overtime goes on the day\u2019s last shift (" + (last.start || "?") + "\u2013" + (last.end || "?") + "), so bank any TOIL there.";
    return;
  }
  bank.hidden = false; btns.forEach(function (b) { b.hidden = false; });
  row.hidden = !ot;
  if (!ot) return;
  var banked = Math.min(Math.max(0, parseFloat(vals.toilHrs) || 0), ot);
  var why = overtimeReason(vals);
  document.getElementById("toilInfo").innerHTML = why
    ? why + ' — every hour is overtime: <b>' + fmtHours(ot) + ' hrs</b>.'
    : split && split.shifts.length > 1
    ? 'This day comes to <b>' + fmtHours(split.total) + ' hrs</b> over ' + split.shifts.length + ' shifts \u2014 <b>' + fmtHours(ot) + ' hrs</b> over your ' + fmtHrsNum(normalDayHours()) + '-hour day.'
    : '<b>' + fmtHours(ot) + ' hrs</b> over your ' + fmtHrsNum(normalDayHours()) + '-hour day.';
  document.getElementById("toilSplit").textContent = banked
    ? fmtToil(ot - banked) + " paid now, " + fmtToil(banked) + " added to your TOIL balance." + (parseFloat(vals.toilHrs) > ot ? " (Capped at the overtime.)" : "")
    : "All overtime is paid. Bank some as TOIL if you'll take it as time off instead.";
}

// Save the tax code to the account and update the hint + region lock in place.
function syncTaxCodeField() {
  var input = document.getElementById("calcTaxCode");
  if (!input) return;
  var raw = input.value.toUpperCase().replace(/[^A-Z0-9 \/]/g, "").slice(0, 12);
  if (raw !== (state.settings.taxCode || "")) saveSetting("taxCode", raw);
  var code = parseTaxCode(raw), hint = document.getElementById("taxCodeHint"), region = document.getElementById("calcRegion");
  if (hint) { hint.textContent = describeTaxCode(code); hint.className = "tax-code-hint" + (code && !code.valid ? " bad" : ""); }
  if (region) {
    var locked = !!(code && code.valid);
    region.disabled = locked;
    region.value = locked ? code.region : (state.calcRegion || "ew");
  }
}
function updateCalcResults() {
  syncTaxCodeField();
  var vals = {
    gross: parseFloat(document.getElementById("calcGross").value) || 0,
    region: document.getElementById("calcRegion").value,
    pensionPct: parseFloat(document.getElementById("calcPensionPct").value) || 0,
    pensionMethod: document.getElementById("calcPensionMethod").value,
    loanPlan: document.getElementById("calcLoanPlan").value,
    taxCode: state.settings.taxCode || ""
  };
  state.calcGross = vals.gross;
  if (!document.getElementById("calcRegion").disabled) state.calcRegion = vals.region;
  state.calcPensionPct = vals.pensionPct;
  state.calcPensionMethod = vals.pensionMethod;
  state.calcLoanPlan = vals.loanPlan;
  var pensionInput = document.getElementById("calcPensionPct");
  if (pensionInput) pensionInput.disabled = vals.pensionMethod === "none";
  var results = document.getElementById("calcResults");
  if (results) results.innerHTML = renderCalcResults(vals);
}

function updateMonthlyResults() {
  syncTaxCodeField();
  if (!document.getElementById("calcRegion").disabled) state.calcRegion = document.getElementById("calcRegion").value;
  state.calcPensionPct = parseFloat(document.getElementById("calcPensionPct").value) || 0;
  state.calcPensionMethod = document.getElementById("calcPensionMethod").value;
  state.calcLoanPlan = document.getElementById("calcLoanPlan").value;
  var pensionInput = document.getElementById("calcPensionPct");
  if (pensionInput) pensionInput.disabled = state.calcPensionMethod === "none";
  var container = document.getElementById("monthlyResults");
  if (container) container.innerHTML = renderMonthlyTables(readCalcState());
}

function scrollToForm() {
  setTimeout(function () {
    var f = document.getElementById("entryForm");
    if (f) f.scrollIntoView({ behavior: "smooth", block: "center" });
  }, 30);
}

function applyPreset(name) { state.summaryPicked = name; render(); }

function toggleTheme() {
  var current = document.documentElement.getAttribute("data-theme");
  var next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  // Only the button changes, so a form you're part way through isn't cleared.
  var btn = document.getElementById("themeToggle"), dark = isDarkMode();
  if (btn) {
    btn.innerHTML = navIcon(dark ? "sun" : "moon");
    btn.title = dark ? "Light mode" : "Dark mode";
    btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }
  syncThemeColor();
}

/* ============ File import wiring ============ */
document.getElementById("fileInput").addEventListener("change", function (ev) {
  var file = ev.target.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function (e) {
    try {
      if (/\.csv$/i.test(file.name)) {
        importWorkbook(readCsvWorkbook(e.target.result));
      } else {
        var data = new Uint8Array(e.target.result);
        var wb2 = XLSX.read(data, { type: "array" });
        importWorkbook(wb2);
      }
    } catch (err) {
      toast("Couldn't read that file: " + err.message);
    }
    ev.target.value = "";
  };
  withXLSX(function () {
    if (/\.csv$/i.test(file.name)) reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  }, function () { ev.target.value = ""; });
});
