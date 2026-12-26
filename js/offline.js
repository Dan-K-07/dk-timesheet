"use strict";

/* Keeps a copy of the app on this device so it opens with no signal (shared by
   DK Timesheet and DK Jobs). The work is done by sw.js, which scripts/build.mjs
   makes from scripts/offline-worker.js. Running straight from the repo there's
   no sw.js, so nothing is kept. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(function () {});
  });
}

/* Loads a tool the first time it's needed. isReady() says if it's there.
   Resolves to true, or false if it couldn't be loaded. */
var toolsLoading = {};
function loadTool(src, isReady) {
  if (isReady()) return Promise.resolve(true);
  if (!toolsLoading[src]) {
    toolsLoading[src] = new Promise(function (done) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { done(isReady()); };
      s.onerror = function () { s.remove(); delete toolsLoading[src]; done(false); }; // so the next try fetches it again
      document.head.appendChild(s);
    });
  }
  return toolsLoading[src];
}
