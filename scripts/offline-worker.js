/* Keeps a copy of the app on the device, so it opens with no signal.
   scripts/build.mjs puts this at the top of each site as sw.js, with the list
   of that build's files in front:
     OFFLINE = { app, build, files: [[address, fingerprint, extra], ...], later: [address, ...] }
   "extra" files aren't named in the page itself (fonts, and tools loaded when needed).
   Only the app itself is kept here, never your data or anything from Supabase. */
"use strict";

var PREFIX = "dk-" + OFFLINE.app + "-";
var CACHE = PREFIX + OFFLINE.build;
var LATER = PREFIX + "later"; // big tools, kept once they've been used
var HOME = new URL("./", self.location).href;
var full = function (address) { return new URL(address, self.location).href; };
var plain = function (href) { return href.split(/[?#]/)[0]; };
// How long a weak signal gets before the kept copy opens instead.
var WAIT = 3000;

// Asked for with ?v= it has to be exactly this build's file. Asked for without
// (fonts, the PDF and zip makers) the name is enough.
var kept = {};
OFFLINE.files.forEach(function (f) { kept[full(f[0])] = full(f[0]); kept[plain(full(f[0]))] = full(f[0]); });
var later = OFFLINE.later.map(full);

async function fingerprint(res) {
  var bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await res.arrayBuffer()));
  return Array.from(bytes, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
// Fetches one file and checks it's the right one. While a new version is going
// live the server can still hand out the old one, or a sign-in page.
async function getFile(address, print, old) {
  var had = old && await old.match(address);
  if (had) return had;
  var res = await fetch(address, { cache: "reload" });
  if (!res.ok || res.redirected || await fingerprint(res.clone()) !== print) throw new Error("not this version: " + address);
  return res;
}
async function getPage() {
  var res = await fetch(HOME, { cache: "reload" }), html = res.ok && !res.redirected ? await res.clone().text() : "";
  // Cloudflare may add to the page, so check it asks for this build's files.
  if (!OFFLINE.files.every(function (f) { return f[2] || html.indexOf(f[0]) !== -1; })) throw new Error("not this version of the page");
  return res;
}
// All or nothing: if anything is missing the last good copy stays in use, and
// the browser tries again next time the app opens.
async function keepApp() {
  var names = (await caches.keys()).filter(function (n) { return n.indexOf(PREFIX) === 0 && n !== LATER && n !== CACHE; });
  var old = names.length ? await caches.open(names[names.length - 1]) : null;
  var cache = await caches.open(CACHE);
  try {
    await cache.put(HOME, await getPage());
    await Promise.all(OFFLINE.files.map(async function (f) { await cache.put(full(f[0]), await getFile(full(f[0]), f[1], old)); }));
  } catch (e) { await caches.delete(CACHE); throw e; }
}
async function tidyUp() {
  var names = await caches.keys();
  await Promise.all(names.filter(function (n) { return n.indexOf(PREFIX) === 0 && n !== CACHE && n !== LATER; }).map(function (n) { return caches.delete(n); }));
  var cache = await caches.open(LATER);
  await Promise.all((await cache.keys()).filter(function (r) { return later.indexOf(r.url) === -1; }).map(function (r) { return cache.delete(r); }));
}

// The page itself: the newest one when there's a connection, otherwise the kept
// one. That includes a very weak signal, and the server being down.
async function openPage(req) {
  var fromKept = async function () { return (await caches.open(CACHE)).match(HOME); };
  var online = fetch(req).then(function (res) {
    return res.status === 404 || res.status >= 500 ? fromKept().then(function (page) { return page || res; }) : res;
  });
  var slow = new Promise(function (done) { setTimeout(done, WAIT); }).then(fromKept).then(function (page) { return page || online; });
  try { return await Promise.race([online, slow]); }
  catch (e) { var page = await fromKept(); if (page) return page; throw e; }
}
async function openFile(req, address) { return (await (await caches.open(CACHE)).match(address)) || fetch(req); }
async function openLater(req) {
  var cache = await caches.open(LATER), had = await cache.match(req.url);
  if (had) return had;
  var res = await fetch(req);
  if (res.ok && !res.redirected) await cache.put(req.url, res.clone());
  return res;
}

self.addEventListener("install", function (ev) { self.skipWaiting(); ev.waitUntil(keepApp()); });
self.addEventListener("activate", function (ev) { ev.waitUntil(tidyUp().then(function () { return self.clients.claim(); })); });
self.addEventListener("fetch", function (ev) {
  var req = ev.request, href = req.url.split("#")[0], page = plain(href);
  if (req.method !== "GET" || new URL(href).origin !== self.location.origin) return;
  // Only the app's own page: signing in to Cloudflare must go straight through.
  if (req.mode === "navigate") { if (page === HOME || page === HOME + "index.html") ev.respondWith(openPage(req)); return; }
  if (kept[href]) ev.respondWith(openFile(req, kept[href]));
  else if (later.indexOf(href) !== -1) ev.respondWith(openLater(req));
});
