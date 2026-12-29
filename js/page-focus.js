"use strict";

/* Keeping your place when a page redraws. Shared by DK Timesheet and DK Jobs. */

/* Pressing a button often redraws the page, which would send anyone using the
   keyboard back to the top. This puts them back on the button they were on. */
function keyboardSpot() {
  var el = document.activeElement;
  if (!el || !el.matches || !el.matches("#app button, #app input[type=checkbox], #app select, #app [tabindex='0']")) return null;
  try { if (!el.matches(":focus-visible")) return null; } catch (e) { return null; }
  var find = el.id ? "#" + CSS.escape(el.id) : "";
  if (!find) {
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.name.indexOf("data-") === 0) find += "[" + a.name + '="' + CSS.escape(a.value) + '"]';
    }
    if (!find) return null;
    if (el.classList.length) find = "." + CSS.escape(el.classList[0]) + find;
  }
  return function () {
    if (document.activeElement && document.activeElement !== document.body) return;
    var again = document.querySelector(find);
    if (again) again.focus({ preventScroll: true });
  };
}
// Rows of filters that slide sideways on a phone: bring the picked one into view.
function showPickedChips() {
  document.querySelectorAll(".scroll-row, .chips").forEach(function (row) {
    var on = row.querySelector(".btn-primary, .chip.active");
    if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  });
}
