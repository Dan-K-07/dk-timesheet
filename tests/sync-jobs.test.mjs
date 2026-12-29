import test from "node:test";
import assert from "node:assert/strict";
import { makeServer, makeDevice, copy } from "./helpers.mjs";

const job = (id, ref, more) => Object.assign({ id, ref, title: "Job " + id, status: "Confirmed", dates: [{ id: "d" + id, start: "2026-02-01", end: "2026-02-01" }], items: [{ id: "i" + id, desc: "Sound", qty: 1, price: 100 }], created: "2026-01-01T00:00:00Z" }, more);
const inv = (id, number, more) => Object.assign({ id, number, kind: "invoice", status: "draft", items: [], date: "2026-01-05" }, more);
const ids = (list) => copy(list).map((e) => e.id).sort();
const find = (list, id) => list.find((e) => e.id === id);

async function twoDevices(seed) {
  const server = makeServer(), phone = makeDevice("jobs", server), laptop = makeDevice("jobs", server);
  await phone.open();
  phone.edit((d) => { d.jobs.push(job("a", "J0001"), job("b", "J0002")); d.settings.nextJobNo = 3; if (seed) seed(d); });
  await phone.send();
  await laptop.open();
  return { server, phone, laptop };
}

test("jobs added on both devices survive, with different job numbers", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((d, c) => d.jobs.push(job("phone", c.nextJobRef())));
  laptop.edit((d, c) => d.jobs.push(job("laptop", c.nextJobRef())));
  await laptop.send();
  await phone.reconnect();
  assert.deepEqual(ids(server.row.data.jobs), ["a", "b", "laptop", "phone"]);
  assert.equal(new Set(server.row.data.jobs.map((j) => j.ref)).size, 4);
  await laptop.heard();
  assert.deepEqual(copy(laptop.state.data), copy(phone.state.data));
});

test("different parts of one job changed on each device are both kept", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((d) => { find(d.jobs, "a").venue = "Hall"; find(d.jobs, "a").items.push({ id: "ip", desc: "Lights", qty: 2, price: 50 }); });
  laptop.edit((d) => { find(d.jobs, "a").items[0].price = 120; d.settings.phone = "01234"; });
  await laptop.send();
  await phone.reconnect();
  const a = find(server.row.data.jobs, "a");
  assert.equal(a.venue, "Hall");
  assert.deepEqual(a.items.map((i) => [i.desc, i.price]), [["Sound", 120], ["Lights", 50]]);
  assert.equal(server.row.data.settings.phone, "01234");
});

test("unsaved typing survives an update from another device, and saving keeps both", async () => {
  const { server, phone, laptop } = await twoDevices();
  find(phone.state.data.jobs, "a").title = "Typed, not saved";
  laptop.edit((d) => { find(d.jobs, "a").venue = "Hall"; find(d.jobs, "b").title = "Changed"; });
  await laptop.send();
  await phone.heard();
  assert.equal(find(phone.state.data.jobs, "a").title, "Typed, not saved");
  assert.equal(phone.ctx.hasChanges(), true);
  phone.edit(() => {});
  await phone.send();
  assert.equal(find(server.row.data.jobs, "a").title, "Typed, not saved");
  assert.equal(find(server.row.data.jobs, "a").venue, "Hall");
  assert.equal(find(server.row.data.jobs, "b").title, "Changed");
});

test("discarding unsaved typing leaves the other device's update in place", async () => {
  const { phone, laptop } = await twoDevices();
  find(phone.state.data.jobs, "a").title = "Typed, not saved";
  laptop.edit((d) => { find(d.jobs, "a").venue = "Hall"; });
  await laptop.send();
  await phone.heard();
  phone.ctx.discardChanges();
  assert.equal(find(phone.state.data.jobs, "a").title, "Job a");
  assert.equal(find(phone.state.data.jobs, "a").venue, "Hall");
  assert.equal(phone.ctx.hasChanges(), false);
});

test("a new job not typed in yet still counts as unchanged after an update", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.state.data.jobs.push(job("new", "J0003"));
  phone.ctx.startNewRecord("jobs", "new");
  laptop.edit((d) => { find(d.jobs, "a").venue = "Hall"; });
  await laptop.send();
  await phone.heard();
  assert.equal(phone.ctx.hasChanges(), false);
  assert.ok(phone.state.newRecord);
  phone.ctx.discardChanges();
  assert.deepEqual(ids(phone.state.data.jobs), ["a", "b"]);
  assert.deepEqual(ids(server.row.data.jobs), ["a", "b"]);
});

test("a popup that is open during an update still saves to the right expense", async () => {
  const { server, phone, laptop } = await twoDevices((d) => d.expenses.push({ id: "e1", date: "2026-01-02", merchant: "Shop", amount: 10 }));
  const open = find(phone.state.data.expenses, "e1");
  laptop.edit((d) => { find(d.expenses, "e1").notes = "laptop"; });
  await laptop.send();
  await phone.heard();
  phone.edit(() => { open.merchant = "New shop"; });
  await phone.send();
  assert.deepEqual([server.row.data.expenses[0].merchant, server.row.data.expenses[0].notes], ["New shop", "laptop"]);
});

test("a subscription payment logged by both devices is only counted once", async () => {
  const { server, phone, laptop } = await twoDevices((d) => d.subscriptions.push({ id: "s1", name: "Cloud", amount: 9, frequency: "monthly", start: "2026-01-04", category: "Software" }));
  phone.online = false;
  phone.edit((d, c) => { c.applySubscriptions(); });
  phone.edit((d) => { d.expenses[0].notes = "phone note"; });
  laptop.edit((d, c) => { c.applySubscriptions(); });
  await laptop.send();
  await phone.reconnect();
  assert.equal(server.row.data.expenses.length, 1);
  assert.equal(server.row.data.expenses[0].notes, "phone note");
});

test("two invoices given the same number are both kept, and the user is told", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((d, c) => d.invoices.push(inv("p", c.nextDocNumber("invoice"))));
  laptop.edit((d, c) => { d.invoices.push(inv("l1", c.nextDocNumber("invoice"))); d.invoices.push(inv("l2", c.nextDocNumber("invoice"))); });
  await laptop.send();
  await phone.reconnect();
  assert.deepEqual(ids(server.row.data.invoices), ["l1", "l2", "p"]);
  assert.equal(find(server.row.data.invoices, "p").number, "INV-0001"); // never renumbered behind your back
  assert.equal(server.row.data.settings.nextInvoiceNo, 3);
  assert.ok(phone.toasts.some((t) => t.includes("INV-0001")), phone.toasts.join("|"));
});

test("the next invoice number carries on from whichever device used more", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  laptop.edit((d, c) => { c.nextDocNumber("invoice"); c.nextDocNumber("invoice"); });
  phone.edit((d, c) => { c.nextDocNumber("invoice"); }); // later, but fewer
  await laptop.send();
  await phone.reconnect();
  assert.equal(server.row.data.settings.nextInvoiceNo, 3);
});

test("reopened after being offline: both survive and nothing is left waiting", async () => {
  const { server, phone, laptop } = await twoDevices();
  phone.online = false;
  phone.edit((d) => d.jobs.push(job("phone", "J0003")));
  laptop.edit((d) => { d.jobs = d.jobs.filter((j) => j.id !== "b"); });
  await laptop.send();
  const again = phone.reopen();
  await again.open();
  assert.deepEqual(ids(server.row.data.jobs), ["a", "phone"]);
  assert.equal(again.pending(), false);
});

test("first ever login seeds the account", async () => {
  const server = makeServer(), phone = makeDevice("jobs", server);
  await phone.open();
  assert.equal(server.row.data.settings.email, "test@example.com");
});

/* ---- Logging out ---- */
test("logging out sends what's waiting, clears this browser, and logging in brings it back", async () => {
  const { server, phone } = await twoDevices();
  phone.edit((d) => { d.settings.businessName = "Made-up Sound"; d.jobs.push(job("c", "J0003")); });
  await phone.logout();
  assert.deepEqual([...phone.storage.keys()].filter((k) => !/theme|client_id/.test(k)), []);
  assert.equal(phone.state.data.jobs.length, 0);
  await phone.login();
  assert.deepEqual(ids(phone.state.data.jobs), ["a", "b", "c"]);
  assert.deepEqual(ids(server.row.data.jobs), ["a", "b", "c"]);
});
test("signal lost straight after logging in: the account's settings and jobs aren't reset", async () => {
  const { server, phone } = await twoDevices();
  phone.edit((d) => { d.settings.businessName = "Made-up Sound"; d.settings.paymentTerms = 14; });
  await phone.logout();
  phone.online = false;
  await phone.login();
  phone.edit((d) => d.jobs.push(job("c", "J0003")));
  await phone.reconnect();
  assert.deepEqual([server.row.data.settings.businessName, server.row.data.settings.paymentTerms], ["Made-up Sound", 14]);
  assert.deepEqual(ids(server.row.data.jobs), ["a", "b", "c"]);
});

test("while the other side is in charge, changes wait here and go up afterwards", async () => {
  const { server, phone } = await twoDevices();
  const writes = server.writes;
  phone.ctx.standbyInfo = { side: "nuc", in_charge: "standby", can_save: false };
  phone.edit((d) => d.jobs.push(job("waiting", "J0009")));
  await phone.send();
  assert.equal(server.writes, writes);
  assert.equal(phone.pending(), true);
  assert.match(phone.ctx.standbyMessage(phone.ctx.standbyInfo), /standby site is in charge/);
  phone.ctx.standbyInfo = { side: "nuc", in_charge: "nuc", can_save: true };
  await phone.send();
  assert.equal(phone.pending(), false);
  assert.ok(find(server.row.data.jobs, "waiting"));
});

test("a view-only standby doesn't log subscription payments by itself", async () => {
  const { phone } = await twoDevices((d) => d.subscriptions.push({ id: "s1", name: "Software", amount: 10, frequency: "monthly", start: "2025-12-01", active: true }));
  phone.ctx.standbyInfo = { side: "standby", in_charge: "nuc", can_save: false };
  const before = phone.state.data.expenses.length;
  phone.ctx.runSubscriptions();
  assert.equal(phone.state.data.expenses.length, before);
  assert.equal(phone.pending(), false);
});
