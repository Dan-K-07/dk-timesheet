"use strict";

/* ============ Init ============ */
load();
state.tab = pageFromAddress() || state.tab;
render();
syncThemeColor();
initAuth();

/* Warn before closing or reloading the tab while a half-filled form
   (new/edit entry, copy shift, expense) has changes that aren't saved. */
function openFormChanged() {
  var boxes = document.querySelectorAll(".entry-form input, .entry-form select, .entry-form textarea");
  for (var i = 0; i < boxes.length; i++) {
    var b = boxes[i];
    if (b.type === "checkbox" || b.type === "radio") { if (b.checked !== b.defaultChecked) return true; }
    else if (b.tagName === "SELECT") {
      var start = 0; // with nothing marked "selected", a dropdown starts on its first option
      for (var j = 0; j < b.options.length; j++) if (b.options[j].defaultSelected) start = j;
      if (b.options.length && b.selectedIndex !== start) return true;
    } else if (b.type !== "file" && b.value !== b.defaultValue) return true;
  }
  return false;
}
window.addEventListener("beforeunload", function (ev) {
  if (openFormChanged()) { ev.preventDefault(); ev.returnValue = ""; }
});
