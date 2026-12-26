import test from "node:test";
import assert from "node:assert/strict";
import { makeServer, makeDevice, copy } from "./helpers.mjs";

const shift = (id, date, more) => Object.assign({ id, date, start: "09:00", end: "17:00", breakHrs: "0.5", rate: 10, type: "Warehouse", notes: "" }, more);
const ids = (list) => copy(list).map((e) => e.id).sort();
const find = (list, id) => list.find((e) => e.id === id);

// Two devices, both up to date with the same two shifts.
async function twoDevices() {
  const server = makeServer(), phone = makeDevice("timesheets", server), laptop = makeDevice("timesheets", server);
  await phone.open();
  phone.edit((s) => s.entries.push(shift("a", "2026-01-01"), shift("b", "2026-01-02")));
  await phone.send();
  await laptop.open();
  return { server, phone, laptop };
}

test("a shift added offline and a shift added elsewhere both survive", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  await phone.send();
  assert.equal(phone.pending(), true);
  laptop.edit((s) => s.entries.push(shift("laptop", "2026-01-04")));
  await laptop.send();
  await phone.reconnect();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "laptop", "phone"]);
  assert.deepEqual(ids(phone.state.entries), ["a", "b", "laptop", "phone"]);
  assert.equal(phone.pending(), false);
  await laptop.heard();
  assert.deepEqual(ids(laptop.state.entries), ["a", "b", "laptop", "phone"]);
});

test("the same after the app was closed and reopened while offline", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  laptop.edit((s) => { s.entries = s.entries.filter((e) => e.id !== "a"); s.entries.push(shift("laptop", "2026-01-04")); });
  await laptop.send();
  const again = phone.reopen();
  await again.open();
  assert.deepEqual(ids(server.row.entries), ["b", "laptop", "phone"]); // "a" stays deleted
  assert.equal(again.pending(), false);
});

test("different boxes of the same shift changed on each device are both kept", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => { find(s.entries, "a").notes = "from phone"; });
  laptop.edit((s) => { find(s.entries, "a").end = "19:00"; });
  await laptop.send();
  await phone.reconnect();
  assert.equal(find(server.row.entries, "a").notes, "from phone");
  assert.equal(find(server.row.entries, "a").end, "19:00");
});

test("same box changed on both: the later change is kept and the user is told", async () => {
  for (const phoneLast of [false, true]) {
    const { server, phone, laptop } = await twoDevices();
    phone.online = false;
    const onPhone = () => phone.edit((s) => { find(s.entries, "a").end = "18:00"; });
    if (!phoneLast) onPhone();
    laptop.edit((s) => { find(s.entries, "a").end = "19:00"; });
    await laptop.send();
    if (phoneLast) onPhone();
    await phone.reconnect();
    assert.equal(find(server.row.entries, "a").end, phoneLast ? "18:00" : "19:00");
    assert.ok(phone.toasts.some((t) => /both devices/i.test(t) && t.includes("2026-01-01")), phone.toasts.join("|"));
  }
});

test("deletes: an untouched shift stays deleted, a changed one is kept", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => { s.entries = []; });
  laptop.edit((s) => { find(s.entries, "b").notes = "changed"; });
  await laptop.send();
  await phone.reconnect();
  assert.deepEqual(ids(server.row.entries), ["b"]);
});

test("settings changed on each device are both kept", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.setting("leaveYears", { 2026: { days: 20, bank: 8, carry: 0 } });
  laptop.setting("leaveYears", { 2027: { days: 22, bank: 8, carry: 0 } });
  laptop.setting("taxCode", "1257L");
  await laptop.send();
  await phone.reconnect();
  assert.deepEqual(Object.keys(server.row.settings.leaveYears), ["2026", "2027"]);
  assert.equal(server.row.settings.taxCode, "1257L");
  assert.equal(phone.state.settings.taxCode, "1257L");
});

test("another device saving at the very same moment is not overwritten", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  server.beforeWrite = () => {
    server.row = Object.assign({}, server.row, { entries: server.row.entries.concat(shift("laptop", "2026-01-04")), updated_by: "other", updated_at: "2026-01-05T09:30:00.123456+00:00" });
  };
  await phone.send();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "laptop", "phone"]);
});

test("a save that arrived but whose reply was lost is not treated as a clash", async () => {
  const { server, phone } = await twoDevices();
  server.loseNextReply = true;
  phone.edit((s) => { find(s.entries, "a").end = "18:00"; });
  await phone.send();
  assert.equal(phone.pending(), true);
  phone.edit((s) => { find(s.entries, "a").end = "18:30"; s.entries = s.entries.filter((e) => e.id !== "b"); });
  await phone.send();
  assert.deepEqual(ids(server.row.entries), ["a"]);
  assert.equal(server.row.entries[0].end, "18:30");
  assert.ok(!phone.toasts.some((t) => /both devices/i.test(t)));
});

test("offline changes made on the old app version (no starting copy) lose nothing", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  phone.storage.delete("dk_timesheet_synced_copy_v1");
  laptop.edit((s) => s.entries.push(shift("laptop", "2026-01-04")));
  await laptop.send();
  await phone.reopen().open();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "laptop", "phone"]);
});

test("two tabs on one device don't undo each other", async () => {
  const { server, phone } = await twoDevices();
  const tab2 = phone.reopen();
  await tab2.open();
  phone.edit((s) => s.entries.push(shift("tab1", "2026-01-03")));
  await phone.send();
  tab2.edit((s) => s.entries.push(shift("tab2", "2026-01-04")));
  const reopened = phone.reopen(); // closed before tab 2's change was sent
  await reopened.open();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "tab1", "tab2"]);
});

test("a late live update doesn't put old data back", async () => {
  const { server, phone, laptop } = await twoDevices();
  laptop.edit((s) => s.entries.push(shift("laptop", "2026-01-04")));
  await laptop.send();
  const late = { new: copy(server.row) };
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  await phone.send();
  await phone.ctx.handleRemoteChange(late);
  assert.deepEqual(ids(phone.state.entries), ["a", "b", "laptop", "phone"]);
});

test("a half-typed form isn't redrawn by someone else's change", async () => {
  const { phone, laptop } = await twoDevices();
  laptop.edit((s) => s.entries.push(shift("laptop", "2026-01-04")));
  await laptop.send();
  phone.typing = true;
  const before = phone.renders;
  await phone.heard();
  assert.equal(phone.renders, before);
  assert.deepEqual(ids(phone.state.entries), ["a", "b", "laptop"]);
});

test("full browser storage: the shifts still save, and still merge", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.full = [...phone.storage.values()].join("").length + 120; // room for the shifts only
  phone.edit((s) => s.entries.push(shift("phone", "2026-01-03")));
  assert.equal(JSON.parse(phone.storage.get("dk_timesheet_entries_v1")).length, 3);
  laptop.edit((s) => s.entries.push(shift("laptop", "2026-01-04")));
  await laptop.send();
  await phone.reopen().open();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "laptop", "phone"]);
});

test("first ever login seeds the account; a new device then receives it", async () => {
  const server = makeServer(), phone = makeDevice("timesheets", server);
  phone.state.entries = [shift("a", "2026-01-01")];
  await phone.open();
  assert.deepEqual(ids(server.row.entries), ["a"]);
  const laptop = makeDevice("timesheets", server);
  await laptop.open();
  assert.deepEqual(ids(laptop.state.entries), ["a"]);
});

test("an account with no settings yet gets this device's settings", async () => {
  const { server, phone } = await twoDevices();
  server.row.settings = {};
  phone.state.settings.taxCode = "1257L";
  phone.ctx.storeSettingsLocally();
  await phone.reopen().open();
  assert.equal(server.row.settings.taxCode, "1257L");
});

/* ---- Logging out ---- */
const saved = (device) => [...device.storage.keys()].filter((k) => !/theme|client_id/.test(k));
test("logging out sends what's waiting, then takes the data off this browser", async () => {
  const { server, phone } = await twoDevices();
  phone.edit((s) => s.entries.push(shift("c", "2026-01-03")));
  await phone.logout();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "c"]);
  assert.deepEqual([saved(phone), copy(phone.state.entries)], [[], []]);
  await phone.login();
  assert.deepEqual(ids(phone.state.entries), ["a", "b", "c"]);
  phone.edit((s) => { s.entries = s.entries.filter((e) => e.id !== "a"); });
  await phone.send();
  assert.deepEqual(ids(server.row.entries), ["b", "c"]);
});
test("logging out with no signal keeps changes that couldn't be sent", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((s) => s.entries.push(shift("c", "2026-01-03")));
  await phone.logout();
  assert.equal(phone.storage.has("dk_timesheet_auth_v1"), false);
  assert.match(phone.toasts.at(-1), /kept in this browser/);
  laptop.edit((s) => s.entries.push(shift("d", "2026-01-04")));
  await laptop.send();
  phone.online = true;
  await phone.login();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "c", "d"]);
  assert.equal(phone.pending(), false);
});
test("logged out with nothing waiting and no signal: cleared, and the account is untouched", async () => {
  const { server, phone } = await twoDevices(), writes = server.writes;
  phone.online = false;
  await phone.logout();
  assert.deepEqual(saved(phone), []);
  phone.online = true;
  await phone.login();
  assert.equal(server.writes, writes);
  assert.deepEqual(ids(phone.state.entries), ["a", "b"]);
});
test("signal lost straight after logging in: new work joins the account, settings aren't reset", async () => {
  const { server, phone } = await twoDevices();
  phone.setting("dailyHours", 10);
  await phone.send();
  await phone.logout();
  phone.online = false;
  await phone.login();
  phone.edit((s) => s.entries.push(shift("c", "2026-01-03")));
  await phone.reconnect();
  assert.deepEqual(ids(server.row.entries), ["a", "b", "c"]);
  assert.equal(server.row.settings.dailyHours, 10);
  assert.equal(phone.state.settings.dailyHours, 10);
});
test("one site for both apps: the other app's data goes too, unless it has unsent changes", async () => {
  const { phone, laptop } = await twoDevices();
  for (const d of [phone, laptop]) d.storage.set("dk_jobs_data_v1", "{}");
  laptop.storage.set("dk_jobs_unsynced_v1", "{}");
  await phone.logout(); await laptop.logout();
  assert.equal(phone.storage.has("dk_jobs_data_v1"), false);
  assert.equal(laptop.storage.has("dk_jobs_data_v1"), true);
});
test("a login that ends by itself keeps the data", async () => {
  const { phone } = await twoDevices();
  phone.ctx.endSession();
  assert.deepEqual(ids(phone.state.entries), ["a", "b"]);
  assert.ok(phone.storage.has("dk_timesheet_entries_v1"));
});
