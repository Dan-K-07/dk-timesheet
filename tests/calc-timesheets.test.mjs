// Locks in how DK Timesheet works out hours, overtime, pay, TOIL, holiday and
// take-home pay today. If one of these fails, a figure Dan relies on has
// changed: ask before changing the expected number. Tests marked "as it is
// now" record results that may not be what's wanted.
import test from "node:test";
import assert from "node:assert/strict";
import { loadApp, timesheet, shift, plain, pence } from "./calc-helpers.mjs";

/* [hours, hours worked, pay, overtime] for one entry. */
const figures = (app, e) => [app.computeHours(e), app.computeHoursWorked(e), app.computePay(e), app.computeOvertime(e)];
const one = (e, settings) => figures(timesheet([e], settings), e);

/* ---- Hours, breaks and pay ---- */
test("a normal weekday: break comes off, pay is hours worked x rate", () => {
  assert.deepEqual(one(shift("2026-06-10", "09:00", "17:30")), [8.5, 8, 120, 0]);
});
test("overtime is paid at the normal hourly rate", () => {
  assert.deepEqual(one(shift("2026-06-10", "08:00", "19:00")), [11, 10.5, 157.5, 2.5]);
});
test("a blank break is no break, and none is added to a long shift", () => {
  assert.deepEqual(one(shift("2026-06-10", "06:00", "22:00", { breakHrs: "" })), [16, 16, 240, 8]);
});
test("no times or no rate means no pay, not zero", () => {
  assert.deepEqual(one(shift("2026-06-10", "", "")), [null, null, null, 0]);
  assert.equal(one(shift("2026-06-10", "09:00", "17:30", { rate: "" }))[2], null);
});
test("as it is now: same start and finish is 0 hours, not 24", () => {
  assert.deepEqual(one(shift("2026-06-10", "09:00", "09:00", { breakHrs: "" })), [0, 0, 0, 0]);
});
test("a break longer than the shift is spotted (it would give minus pay)", () => {
  const app = timesheet([]), long = (start, end, breakHrs) => app.breakTooLong({ start, end, breakHrs });
  assert.deepEqual([long("09:00", "10:00", "2"), long("09:00", "10:00", "1"), long("22:00", "02:00", "0.5"), long("", "", "0.5"), long("09:00", "10:00", "")], [true, false, false, false, false]);
  // One saved before this check still shows as it did.
  assert.deepEqual(one(shift("2026-06-10", "09:00", "10:00", { breakHrs: "2" })), [1, -1, -15, 0]);
});
test("typing a break: hh:mm, decimal hours, or minutes when over 12", () => {
  const { parseDuration } = timesheet([]);
  assert.deepEqual(["00:30", "1:15", "0.5", "30", "12", "13", "", "abc"].map((v) => parseDuration(v, true)),
    ["0.5", "1.25", "0.5", "0.5", "12", "0.2167", "", ""]);
});

/* ---- Overnight and clock changes ---- */
test("an overnight shift belongs to the day it starts", () => {
  assert.deepEqual(one(shift("2026-06-10", "20:00", "06:00")), [10, 9.5, 142.5, 1.5]);
  // Friday night into Saturday: only the hours past 8 are overtime.
  assert.deepEqual(one(shift("2026-06-12", "18:00", "04:00")), [10, 9.5, 142.5, 1.5]);
  // Sunday night into Monday: all overtime.
  assert.deepEqual(one(shift("2026-06-14", "22:00", "06:00")), [8, 7.5, 112.5, 7.5]);
});
// Dan's rule (29 Dec 2026): always paid for the hours actually worked.
const hoursOn = (date, start, end) => one(shift(date, start, end, { breakHrs: "" }))[0];
test("clocks go forward: a shift across 01:00-02:00 is an hour shorter", () => {
  // Clocks go forward at 01:00 on 29 March 2026.
  assert.equal(hoursOn("2026-03-28", "22:00", "06:00"), 7);
  assert.equal(hoursOn("2026-03-29", "00:00", "08:00"), 7);
  // Pay, break and Sunday overtime follow the actual hours.
  assert.deepEqual(one(shift("2026-03-29", "00:00", "08:00")), [7, 6.5, 97.5, 6.5]);
  // Not across the change: as typed.
  assert.equal(hoursOn("2026-03-28", "17:00", "01:00"), 8);
  assert.equal(hoursOn("2026-03-29", "02:00", "10:00"), 8);
  assert.equal(hoursOn("2026-03-29", "22:00", "06:00"), 8);
  assert.equal(hoursOn("2026-03-27", "22:00", "06:00"), 8);
  // Times inside the hour that doesn't exist never give minus hours.
  assert.equal(hoursOn("2026-03-29", "01:30", "02:00"), 0);
  assert.equal(hoursOn("2026-03-28", "22:00", "01:30"), 3);
});
test("clocks go back: a shift across 01:00-02:00 is an hour longer", () => {
  // Clocks go back at 02:00 on 25 October 2026.
  assert.equal(hoursOn("2026-10-24", "22:00", "06:00"), 9);
  assert.equal(hoursOn("2026-10-25", "00:00", "08:00"), 9);
  assert.deepEqual(one(shift("2026-10-25", "00:00", "08:00")), [9, 8.5, 127.5, 8.5]);
  // Not across the change: as typed.
  assert.equal(hoursOn("2026-10-24", "08:45", "00:45"), 16);
  assert.equal(hoursOn("2026-10-25", "02:00", "10:00"), 8);
  assert.equal(hoursOn("2026-10-25", "22:00", "06:00"), 8);
  // 01:30 happens twice; the first one is meant, so a split shift still adds up.
  assert.equal(hoursOn("2026-10-24", "22:00", "01:30") + hoursOn("2026-10-25", "01:30", "06:00"), 9);
});
test("clock changes land on the last Sunday of March and October every year", () => {
  const { clockChangeOn } = timesheet([]);
  for (const d of ["2023-03-26", "2024-03-31", "2025-03-30", "2027-03-28"]) assert.equal(clockChangeOn(d), -1, d);
  for (const d of ["2023-10-29", "2024-10-27", "2025-10-26", "2027-10-31"]) assert.equal(clockChangeOn(d), 1, d);
  for (const d of ["2026-03-22", "2026-03-30", "2026-10-18", "2026-10-31", "2026-05-31", ""]) assert.equal(clockChangeOn(d), 0, d);
});
test("the entry form says why the hours differ from the times", () => {
  const app = timesheet([]), note = (date, start, end) => app.clockChangeNote({ date, start, end });
  assert.match(note("2026-03-28", "22:00", "06:00"), /forward.*1 hour less/);
  assert.match(note("2026-10-24", "22:00", "06:00"), /back.*1 hour more/);
  assert.equal(note("2026-06-10", "22:00", "06:00"), "");
  assert.match(app.formPreviewText(shift("2026-10-24", "22:00", "06:00")), /Clocks go back/);
});
test("dates next to a clock change don't slip a day", () => {
  const app = timesheet([]);
  assert.equal(app.dayBefore("2026-03-30"), "2026-03-29");
  assert.equal(app.dayBefore("2026-10-26"), "2026-10-25");
  assert.equal(app.addDaysIso("2026-03-28", 2), "2026-03-30");
  assert.equal(app.allOvertimeDay("2026-03-29"), "Sunday");
  assert.equal(app.allOvertimeDay("2026-10-26"), "");
});
test("a long shift past midnight, logged in two parts: the second is all overtime", () => {
  const mon = shift("2026-06-08", "15:00", "00:00", { breakHrs: "" }), tue = shift("2026-06-09", "00:00", "10:00", { breakHrs: "" });
  const app = timesheet([mon, tue]);
  assert.deepEqual([app.computeOvertime(mon), app.computeOvertime(tue)], [1, 10]);
  assert.equal(app.overtimeReason(tue), "Carries on from the day before");
  tue.cont = "no"; app.workByDateCache = null;
  assert.equal(app.computeOvertime(tue), 2);
  // Ticked by hand when the first part isn't there to spot.
  const alone = shift("2026-06-16", "00:00", "10:00", { breakHrs: "", cont: "yes" });
  assert.equal(one(alone)[3], 10);
});
test("the second part of a long shift doesn't use up the day's normal hours", () => {
  const mon = shift("2026-06-08", "16:00", "23:59", { breakHrs: "" }), early = shift("2026-06-09", "00:00", "02:00", { breakHrs: "" }), late = shift("2026-06-09", "12:00", "21:00", { breakHrs: "" });
  const app = timesheet([mon, early, late]);
  assert.deepEqual([app.computeOvertime(early), app.computeOvertime(late)], [2, 1]);
});

/* ---- Weekends, bank holidays, split days ---- */
test("every hour on a weekend or bank holiday is overtime, at the same rate", () => {
  assert.deepEqual(one(shift("2026-06-13", "09:00", "13:30")), [4.5, 4, 60, 4]);
  assert.deepEqual(one(shift("2026-06-14", "09:00", "13:30")), [4.5, 4, 60, 4]);
  assert.deepEqual(one(shift("2026-05-25", "09:00", "17:30")), [8.5, 8, 120, 8]);
});
test("bank holidays for England and Wales", () => {
  const app = timesheet([]);
  const on = (y) => plain(app.ukBankHolidays(y)).map((b) => b.date);
  assert.deepEqual(on(2025), ["2025-01-01", "2025-04-18", "2025-04-21", "2025-05-05", "2025-05-26", "2025-08-25", "2025-12-25", "2025-12-26"]);
  assert.deepEqual(on(2026), ["2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28"]);
  assert.deepEqual(on(2027), ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28"]);
});
test("a split day is added up, and the overtime goes on the last shift", () => {
  const am = shift("2026-06-10", "07:00", "12:00", { breakHrs: "" }), pm = shift("2026-06-10", "17:00", "22:00", { breakHrs: "" });
  const app = timesheet([pm, am]);
  assert.deepEqual([app.computeOvertime(am), app.computeOvertime(pm)], [0, 2]);
});
test("counted per entry instead, each shift has its own 8 hours", () => {
  const am = shift("2026-06-10", "07:00", "12:00", { breakHrs: "" }), pm = shift("2026-06-10", "13:00", "22:00", { breakHrs: "" });
  const app = timesheet([am, pm], { overtimeMode: "entry" });
  assert.deepEqual([app.computeOvertime(am), app.computeOvertime(pm)], [0, 1]);
});
test("the normal day comes from Settings, and 0 turns overtime off", () => {
  const e = () => shift("2026-06-10", "09:00", "19:30");
  assert.equal(one(e(), { dailyHours: 7.5 })[3], 2.5);
  assert.equal(one(e(), { dailyHours: 0 })[3], 0);
});
test("holiday, sick and off days are paid by their hours, with no overtime", () => {
  for (const type of ["Holiday", "Bank Holiday", "TOIL", "Sick", "Off"]) assert.deepEqual(one(shift("2026-06-13", "09:00", "19:30", { type })), [10.5, 10, 150, 0], type);
});

/* ---- TOIL and holiday ---- */
test("banked TOIL isn't paid when worked, and is paid when taken", () => {
  const work = shift("2026-06-10", "08:00", "19:00", { toilHrs: "2" }), off = shift("2026-06-11", "09:00", "11:00", { type: "TOIL", breakHrs: "" });
  const app = timesheet([work, off]);
  assert.deepEqual([app.computePay(work), app.computePay(off)], [127.5, 30]);
  assert.deepEqual(plain(app.toilTotals()), { earned: 2, used: 2, balance: 0 });
});
test("a TOIL day with no times uses a normal day, but shows no pay", () => {
  const off = shift("2026-06-11", "", "", { type: "TOIL", breakHrs: "" }), app = timesheet([off]);
  assert.equal(app.toilUsed(off), 8);
  assert.equal(app.computePay(off), null);
});
test("a bulk edit cuts banked TOIL to the overtime that's left, and says which days", () => {
  const long = (more) => shift("2026-06-10", "08:00", "19:00", Object.assign({ toilHrs: "2.5" }, more)); // 2.5 hours over
  const edit = (patch) => {
    const e = long(), other = long({ date: "2026-06-11" }), app = timesheet([e, other]);
    const r = plain(app.applyBulkEdit([e.id], patch));
    assert.equal(other.toilHrs, "2.5");
    return [e.toilHrs, app.computePay(e), r.trimmed];
  };
  assert.deepEqual(edit({ end: "16:30" }), ["", 120, ["2026-06-10"]]); // was £82.50
  assert.deepEqual(edit({ end: "18:00" }), ["1.5", 120, ["2026-06-10"]]);
  assert.deepEqual(edit({ type: "Sick" }), ["", 157.5, ["2026-06-10"]]);
  assert.deepEqual(edit({ end: "20:00" }), ["2.5", 135, []]);
  assert.deepEqual(edit({ rate: "20" }), ["2.5", 160, []]);
});
test("a bulk edit that would leave a break longer than a shift changes nothing", () => {
  const a = shift("2026-06-10", "08:00", "19:00"), b = shift("2026-06-11", "18:00", "19:00"), app = timesheet([a, b]);
  assert.deepEqual(plain(app.applyBulkEdit([a.id, b.id], { breakHrs: "2" })), { badBreaks: ["2026-06-11"], trimmed: [] });
  assert.deepEqual([a.breakHrs, b.breakHrs], ["0.5", "0.5"]);
});
test("a holiday with no times: 8 paid hours before 2025, no pay from then on", () => {
  const off = (date, more) => shift(date, "", "", Object.assign({ type: "Holiday" }, more));
  assert.deepEqual(one(off("2024-12-31")), [null, 8, 120, 0]);
  assert.deepEqual(one(off("2024-06-12", { rate: "12.5" }), { dailyHours: 10 }), [null, 8, 100, 0]);
  assert.deepEqual(one(off("2025-01-01")), [null, null, null, 0]);
  assert.equal(one(off("2024-06-12", { rate: "" }))[2], null);
  assert.deepEqual(one(off("2024-06-12", { start: "09:00", end: "13:00", breakHrs: "" })), [4, 4, 60, 0]);
  for (const type of ["TOIL", "Sick", "Off", "Warehouse"]) assert.equal(one(off("2024-06-12", { type }))[2], null);
  const e = off("2024-06-12"), app = timesheet([e], { dailyHours: 7.5 });
  assert.equal(app.holidayHours(e), 7.5); // still one day of the allowance
});
test("holiday comes off the year's days, bank holidays come off their own", () => {
  const off = (date, more) => shift(date, "", "", Object.assign({ type: "Holiday", breakHrs: "" }, more));
  const app = timesheet([off("2026-05-25"), off("2026-06-10"), off("2026-12-30"), off("2026-06-11", { start: "09:00", end: "13:00" }),
    shift("2025-06-10", "08:00", "19:00", { toilHrs: "2.5" })], { leaveYears: { 2026: { days: 20, bank: 8, carry: 1 } } });
  const y = app.leaveYear(2026);
  assert.equal(y.holLeftH / 8, 18.5);
  assert.deepEqual([y.hol.taken / 8, y.hol.booked / 8, y.bankLeft], [1.5, 1, 7]);
  assert.equal(y.toilBalance, 0); // 2025's 2.5 hours stay in 2025
});
test("a Bank Holiday entry comes off the bank holidays, whatever its date", () => {
  const off = (date, type) => shift(date, "09:00", "17:30", { type });
  const app = timesheet([off("2027-01-01", "Bank Holiday"), off("2027-06-10", "Bank Holiday"), off("2027-06-11", "Holiday")], { leaveYears: { 2027: { days: 20, bank: 8, carry: 0 } } });
  const y = app.leaveYear(2027);
  assert.deepEqual([y.bankLeft, y.holLeftH / 8], [6, 19]);
  assert.deepEqual(plain(y.rows.map((r) => [r.kind, r.note || ""])), [["bank", "New Year's Day"], ["bank", ""], ["holiday", ""]]);
});
test("moving bank holidays from Holiday to Bank Holiday changes no pay, hours or days left", () => {
  const figures = (type) => {
    const app = timesheet(plain(timesheet([]).ukBankHolidays(2027)).map((b) => shift(b.date, "09:00", "17:30", { type })), { leaveYears: { 2026: { days: 20, bank: 8, carry: 0 } } });
    const y = app.leaveYear(2027), s = app.summaryStats();
    return [y.bankLeft, y.holLeftH, y.toilBalance, y.bank.booked, s.totalHours, s.totalPay];
  };
  assert.deepEqual(figures("Bank Holiday"), figures("Holiday"));
  assert.deepEqual(figures("Bank Holiday"), [0, 160, 0, 8, 64, 960]);
});
test("a Bank Holiday with no times follows the same rule as a Holiday", () => {
  const off = (date) => one(shift(date, "", "", { type: "Bank Holiday" }));
  assert.deepEqual(off("2023-05-08"), [null, 8, 120, 0]);
  assert.deepEqual(off("2027-01-01"), [null, null, null, 0]);
});
test("Bank Holiday has its own share on the Summary and is read from a spreadsheet", () => {
  const app = timesheet([shift(today, "09:00", "17:30"), shift(today, "09:00", "17:30", { type: "Bank Holiday" })]);
  assert.deepEqual([app.summaryStats().breakdown["Bank Holiday"], app.summaryStats().breakdown.Holiday], [0.5, 0]);
  assert.deepEqual([app.matchType("bank holiday"), app.matchType("Bank Hol")], ["Bank Holiday", "Bank Hol"]);
});
test("days used are shown as a total first, then what's upcoming", () => {
  const app = timesheet([]);
  assert.equal(app.leaveUsedText(19 * 8, 8, 20 * 8), "20 of 20 days used \u00B7 19 taken, 1 upcoming");
  assert.equal(app.leaveUsedText(57.5, 8, 64), "8.19 of 8 days used \u00B7 7.19 taken, 1 upcoming");
  assert.equal(app.leaveUsedText(0, 0, 160), "0 of 20 days used");
});
// 2025 ends 2.5 hours up, 2026 ends 5.5 hours down (2.5 banked, 8 taken).
const toilYears = (settings) => timesheet([shift("2025-06-10", "08:00", "19:00", { toilHrs: "2.5" }),
  shift("2026-06-10", "08:00", "19:00", { toilHrs: "2.5" }), shift("2026-06-11", "", "", { type: "TOIL", breakHrs: "" })], settings);
const toilByYear = (app) => [2025, 2026, 2027].map((y) => { const l = app.leaveYear(y); return [l.toilBefore, l.toilBalance]; });
test("TOIL starts at 0 each year, whether the last one ended up or down", () => {
  const app = toilYears();
  assert.deepEqual(toilByYear(app), [[0, 2.5], [0, -5.5], [0, 0]]);
  assert.equal(app.toilTotals(app.toilYearEntries(2026)).balance, -5.5);
});
test("with carry-over on in Settings, TOIL rolls from year to year", () => {
  const app = toilYears({ toilCarryOver: true });
  assert.deepEqual(toilByYear(app), [[0, 2.5], [2.5, -3], [-3, -3]]);
  assert.equal(app.toilTotals(app.toilYearEntries(2026)).balance, -3);
});
test("TOIL carry-over is off until it's switched on, and is saved to the account", () => {
  const app = timesheet([]);
  assert.equal(app.normalizeSettings({}).toilCarryOver, false);
  assert.equal(app.normalizeSettings({ toilCarryOver: true }).toilCarryOver, true);
  assert.equal(app.settingsForSync().toilCarryOver, false);
});
test("the Excel export gives TOIL per year, or one total with carry-over on", () => {
  const summary = (app) => {
    const sheets = {};
    app.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: (r) => r, book_append_sheet: (wb, s, name) => { sheets[name] = s; } }, write: () => "" };
    app.offerDownload = () => {};
    app.exportXLSX();
    return plain(sheets.Summary).slice(8, 13);
  };
  assert.deepEqual(summary(toilYears()), [["TOIL Banked", "TOIL Taken", "TOIL Balance", "Year"], [2.5, 0, 2.5, 2025], [2.5, 8, -5.5, 2026], [], ["Month", "Hours Worked", "Pay"]]);
  assert.deepEqual(summary(toilYears({ toilCarryOver: true })).slice(0, 4), [["TOIL Banked", "TOIL Taken", "TOIL Balance"], [5, 8, -3], [], ["Month", "Hours Worked", "Pay"]]);
});

/* ---- Summary and exports ---- */
const today = new Date().getFullYear() + "-06-10";
test("This year stops at 31 December and moves on at New Year", () => {
  const app = timesheet([shift("2025-12-31", "09:00", "17:30"), shift("2026-01-01", "09:00", "17:30"), shift("2026-12-31", "09:00", "17:30"), shift("2027-01-01", "09:00", "17:30")]);
  const show = (day) => { app.todayIso = () => day; app.updateSummaryRange(); const s = app.summaryStats(); return [app.state.summaryFrom, app.state.summaryTo, s.totalHours, s.avgHours]; };
  assert.deepEqual(show("2026-12-26"), ["2026-01-01", "2026-12-31", 16, 8]);
  app.state.summaryPicked = "year"; // the button was pressed, and the page stayed open into January
  assert.deepEqual(show("2027-01-01"), ["2027-01-01", "2027-12-31", 8, 8]);
});
test("the Summary buttons cover whole years, quarters and months", () => {
  const app = timesheet([]);
  const on = (day, name) => { app.todayIso = () => day; const r = app.summaryRange(name); return r.from + " " + r.to; };
  assert.equal(on("2026-12-26", "month"), "2026-12-01 2026-12-31");
  assert.equal(on("2027-02-10", "month"), "2027-02-01 2027-02-28");
  assert.equal(on("2028-02-10", "month"), "2028-02-01 2028-02-29"); // leap year
  assert.equal(on("2026-12-26", "lastQuarter"), "2026-07-01 2026-09-30");
  assert.equal(on("2027-01-01", "lastQuarter"), "2026-10-01 2026-12-31"); // the year before
  assert.equal(on("2027-03-31", "lastQuarter"), "2026-10-01 2026-12-31");
  assert.equal(on("2027-04-01", "lastQuarter"), "2027-01-01 2027-03-31");
  assert.equal(on("2027-07-01", "lastQuarter"), "2027-04-01 2027-06-30");
  assert.equal(on("2027-10-01", "lastQuarter"), "2027-07-01 2027-09-30");
  assert.equal(on("2026-12-26", "quarter"), "2026-10-01 2026-12-31");
  assert.equal(on("2027-01-01", "quarter"), "2027-01-01 2027-03-31");
  assert.equal(on("2027-06-30", "quarter"), "2027-04-01 2027-06-30");
  assert.equal(on("2027-08-15", "quarter"), "2027-07-01 2027-09-30");
  assert.equal(on("2028-02-29", "year"), "2028-01-01 2028-12-31");
  assert.equal(on("2028-02-29", "all"), " ");
});
const twoMonths = () => [shift("2026-05-06", "09:00", "17:30"), shift("2026-05-07", "09:00", "17:30"), shift("2026-06-10", "09:00", "17:30")];
test("summary totals, averages and busiest month", () => {
  const s = timesheet(twoMonths()).summaryStats();
  assert.deepEqual([s.totalHours, s.totalPay, s.avgHours, s.avgPay, s.busiestKey, s.busiestPay], [24, 360, 12, 180, "2026-05", 240]);
});
test("Summary starts on this year; the Excel export still covers everything until a range is picked", () => {
  const app = timesheet([shift("2020-05-06", "09:00", "17:30"), shift(today, "09:00", "17:30")]);
  app.updateSummaryRange();
  assert.deepEqual([app.summaryStats().totalHours, app.exportStats().totalHours], [8, 16]);
  assert.equal(app.state.summaryFrom, today.slice(0, 4) + "-01-01");
  app.state.summaryPicked = "custom"; app.updateSummaryRange();
  assert.equal(app.exportStats().totalHours, 8);
  app.state.summaryFrom = ""; app.updateSummaryRange();
  assert.equal(app.summaryStats().totalHours, 16);
});
test("the Excel export shows the busiest month's own pay", () => {
  const app = timesheet(twoMonths()), sheets = {};
  app.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: (r) => r, book_append_sheet: (wb, s, name) => { sheets[name] = s; } }, write: () => "" };
  app.offerDownload = () => {};
  app.exportXLSX();
  assert.deepEqual(plain(sheets.Summary[3]), [24, 360, 12, 180, "May 2026 (£240.00)"]);
  assert.deepEqual(plain(sheets.All_Data[1]), ["2026-06-10", "09:00", "17:30", 8.5, 0.5, 8, 15, 120, "June 2026", "Warehouse", "", "", ""]);
});

/* ---- Take-home pay ---- */
const takeHome = (app, gross, more) => {
  const r = app.computeTakeHome(Object.assign({ gross, region: "ew", pensionPct: 0, pensionMethod: "none", loanPlan: "", taxCode: "" }, more));
  return [r.incomeTax, r.ni, r.loan, r.pension, r.net].map(pence);
};
test("annual take-home: tax, NI, student loan, pension, take-home", () => {
  const app = timesheet([]);
  assert.deepEqual(takeHome(app, 12570), [0, 0, 0, 0, 12570]);
  assert.deepEqual(takeHome(app, 30000), [3486, 1394.4, 0, 0, 25119.6]);
  assert.deepEqual(takeHome(app, 60000), [11432, 3210.6, 0, 0, 45357.4]);
  assert.deepEqual(takeHome(app, 110000), [33432, 4210.6, 0, 0, 72357.4]); // allowance tapering
  assert.deepEqual(takeHome(app, 150000), [53703, 5010.6, 0, 0, 91286.4]);
  assert.deepEqual(takeHome(app, 30000, { loanPlan: "plan1" }), [3486, 1394.4, 279, 0, 24840.6]);
  assert.deepEqual(takeHome(app, 30000, { pensionPct: 5, pensionMethod: "sacrifice" }), [3186, 1274.4, 0, 1500, 24039.6]);
  assert.deepEqual(takeHome(app, 30000, { pensionPct: 5, pensionMethod: "netpay" }), [3186, 1394.4, 0, 1500, 23919.6]);
  assert.deepEqual(takeHome(app, 30000, { region: "scotland" })[0], 3451.07);
});
test("tax codes", () => {
  const app = timesheet([]);
  const tax = (taxCode) => takeHome(app, 30000, { taxCode })[0];
  assert.deepEqual(["1257L", "BR", "D0", "0T", "NT", "K100", "S1257L", "C1257L"].map(tax), [3484.2, 6000, 12000, 6000, 0, 6201.8, 3449.18, 3484.2]);
  assert.equal(app.parseTaxCode("hello").valid, false);
});
const monthly = (entries, more) => plain(timesheet(entries).monthlyPayeBreakdown(Object.assign({ region: "ew", pensionPct: 0, pensionMethod: "none", loanPlan: "", taxCode: "" }, more)))
  .map((r) => [r.key, r.taxYear, pence(r.gross), pence(r.incomeTax), pence(r.ni), pence(r.net)]);
test("month by month: tax builds up over the year, so a quiet month gives some back", () => {
  const big = { rate: "300" }; // 8 hours = £2,400
  assert.deepEqual(monthly([shift("2026-04-08", "09:00", "17:30", big), shift("2026-05-06", "09:00", "10:30", { breakHrs: "0.5", rate: "100" })]), [
    ["2026-04", "2026/27", 2400, 270.5, 108.2, 2021.3],
    ["2026-05", "2026/27", 100, -189.5, 0, 289.5]
  ]);
});
test("each tax year uses its own rates (all of April counts in the new year)", () => {
  // £3,000 in one month, on emergency code so each month stands alone.
  const month = (d, more) => monthly([shift(d, "09:00", "19:00", { breakHrs: "", rate: "300" })], Object.assign({ taxCode: "1257L M1" }, more))[0];
  assert.deepEqual(["2023-03-08", "2023-04-05", "2023-12-06", "2024-01-10", "2024-03-06", "2024-04-10", "2025-06-11", "2026-04-08"].map((d) => month(d).slice(1)), [
    ["2022/23", 3000, 390.35, 234.3, 2375.35], // NI 12%
    ["2023/24", 3000, 390.35, 234.3, 2375.35],
    ["2023/24", 3000, 390.35, 234.3, 2375.35],
    ["2023/24", 3000, 390.35, 195.25, 2414.4], // NI 10%
    ["2023/24", 3000, 390.35, 195.25, 2414.4],
    ["2024/25", 3000, 390.35, 156.2, 2453.45], // NI 8%
    ["2025/26", 3000, 390.35, 156.2, 2453.45],
    ["2026/27", 3000, 390.35, 156.2, 2453.45]
  ]);
  const scots = ["2023-03-08", "2023-05-10", "2024-05-08", "2025-05-14", "2026-05-13"].map((d) => month(d, { taxCode: "S1257L M1" })[3]);
  assert.deepEqual(scots, [397.13, 397.13, 396.29, 395.08, 392.43]);
  const rates = (d, taxCode) => month(d, { taxCode })[3] / 3000;
  assert.deepEqual(["2023-03-08", "2023-05-10", "2024-05-08"].map((d) => rates(d, "SD1")), [0.41, 0.42, 0.42]);
  assert.deepEqual(["2023-03-08", "2023-05-10", "2024-05-08"].map((d) => rates(d, "SD2")), [0.46, 0.47, 0.45]);
});
test("the higher tax band stopped at £150,000 in 2022/23 and £125,140 since", () => {
  const app = timesheet([]);
  assert.equal(pence(app.cumulativeIncomeTax(150000, 12, "ew", app.TAX_YEARS[2022])), 52460);
  assert.equal(pence(app.cumulativeIncomeTax(150000, 12, "ew", app.TAX_YEARS[2023])), 53703);
  assert.equal(app.taxYearRates(2030), app.TAX_YEARS[app.LATEST_TAX_YEAR]);
});

/* ---- Regular expenses (year view) ---- */
test("bills fall on their day, or the month's last day, and stop while paused", () => {
  const app = timesheet([]);
  const bill = (more) => app.normalizeExpense(Object.assign({ id: "b", name: "Bill", amount: 10, frequency: "monthly", start_date: "2026-01-31" }, more));
  assert.deepEqual(plain(app.paidOccurrences(bill(), "2026-01-01", "2026-04-30")), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  assert.deepEqual(plain(app.paidOccurrences(bill({ paused_periods: [{ from: "2026-02-10", to: "2026-03-10" }] }), "2026-01-01", "2026-04-30")), ["2026-01-31", "2026-03-31", "2026-04-30"]);
  assert.equal(app.paidOccurrences(bill({ frequency: "weekly", start_date: "2026-03-01" }), "2026-03-01", "2026-04-05").length, 6);
});

test("a new entry starts as today with the last shift's times, break, type and rate", () => {
  const app = loadApp("timesheets");
  app.todayIso = () => "2026-12-26";
  app.state.lastRate = 12;
  app.state.entries = [
    shift("2026-12-20", "08:00", "17:00", { type: "Warehouse", rate: 14 }),
    shift("2026-12-22", "07:00", "12:00", { id: "am", type: "Warehouse", rate: 15 }),
    shift("2026-12-22", "13:00", "22:30", { id: "pm", type: "On Site", rate: 15.5, breakHrs: "0.75", notes: "Get-out", toilHrs: "1" }),
    shift("2026-12-24", "", "", { type: "Off", rate: "" }),
    shift("2027-01-01", "", "", { type: "Holiday", rate: 99 }),
    shift("2027-01-05", "09:00", "10:00", { type: "On Site", rate: 88 })
  ];
  assert.deepEqual(plain(app.newEntry()), { date: "2026-12-26", start: "13:00", end: "22:30", breakHrs: "0.75", rate: 15.5, type: "On Site", notes: "", toilHrs: "" });
  app.state.entries = [];
  assert.deepEqual(plain(app.newEntry()), { date: "2026-12-26", start: "", end: "", breakHrs: "0.5", rate: 12, type: "Warehouse", notes: "", toilHrs: "" });
});

/* ---- All Data: the Type filter ---- */
test("All Data shows every ticked type, and everything with none or all ticked", () => {
  const app = loadApp("timesheets");
  app.state.sortDir = "asc";
  app.state.entries = ["Warehouse", "On Site", "Holiday", "", "Warehouse"].map((type, i) =>
    shift("2026-0" + (i + 1) + "-01", "08:00", "17:00", { id: "e" + i, type }));
  const shown = (types, month = "") => {
    app.state.filterTypes = types; app.state.filterMonth = month;
    return plain(app.filteredEntries().map((e) => e.id));
  };
  assert.deepEqual(shown([]), ["e0", "e1", "e2", "e3", "e4"]);
  assert.deepEqual(shown(["On Site"]), ["e1"]);
  assert.deepEqual(shown(["Warehouse", "On Site"]), ["e0", "e1", "e4"]);
  assert.deepEqual(shown(["Warehouse", "On Site"], "2026-05"), ["e4"]);
  assert.deepEqual(shown(["Sick", "TOIL"]), []);
  assert.deepEqual(shown(plain(app.TYPES)), ["e0", "e1", "e2", "e3", "e4"]);
});

test("ticked entries hidden by a filter are left out of Edit and Delete selected", () => {
  const app = loadApp("timesheets");
  app.state.sortDir = "asc";
  app.state.entries = ["Warehouse", "On Site", "Warehouse"].map((type, i) => shift("2026-0" + (i + 1) + "-01", "08:00", "17:00", { id: "e" + i, type }));
  app.state.selectedIds = { e0: true, e1: true };
  assert.deepEqual(plain(app.selectedShownIds()), ["e0", "e1"]);
  app.state.filterTypes = ["Warehouse"];
  assert.deepEqual(plain(app.selectedShownIds()), ["e0"]);
  app.state.filterMonth = "2026-03";
  assert.deepEqual(plain(app.selectedShownIds()), []);
});
