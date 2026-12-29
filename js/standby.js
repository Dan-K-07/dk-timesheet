"use strict";

/* The NUC and the standby (shared by DK Timesheet and DK Jobs). Only one of
   them accepts changes at a time: the database decides (docs/standby.md), and
   this shows which. It does nothing on a site built without standbySwitch. */
var standbyInfo = null;
function hasStandbySwitch() { return !!(window.DK_SITE && window.DK_SITE.standbySwitch); }
function savingPaused() { return !!(standbyInfo && !standbyInfo.can_save); }

async function checkStandby() {
  if (!hasStandbySwitch() || !state.user) return;
  var res;
  try { res = await getSupabase().rpc("standby_state"); } catch (e) { return; }
  if (!res || res.error || !res.data) return; // no connection: what we knew still stands
  var was = savingPaused();
  standbyInfo = res.data;
  drawStandbyBar();
  if (was && !savingPaused()) retryUnsyncedNow();
}
function standbyMessage(s) {
  if (s.side === "standby") {
    if (s.in_charge === "standby") return "The standby is switched on. Hand back once the NUC is running.";
    if (s.in_charge === "moving") return "Handing back to the NUC. View only for a moment.";
    return "Standby, view only. " + (s.copied_at ? "Copied " + new Date(s.copied_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "." : "Nothing copied yet.");
  }
  if (s.can_save) return "";
  if (s.in_charge === "nuc") return "Checking with the standby. Changes wait on this device for a moment.";
  return "The standby site is in charge. Changes made here wait on this device until it hands back.";
}
function drawStandbyBar() {
  var bar = document.getElementById("standbyBar"), text = state.user && standbyInfo ? standbyMessage(standbyInfo) : "";
  if (!text) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "standbyBar"; bar.className = "standby-bar";
    bar.setAttribute("role", "status");
    document.body.appendChild(bar);
  }
  if (bar.firstChild && bar.firstChild.textContent === text) return;
  bar.textContent = "";
  bar.appendChild(document.createElement("span")).textContent = text;
  if (standbyInfo.side === "standby" && standbyInfo.in_charge === "nuc") {
    var b = bar.appendChild(document.createElement("button"));
    b.type = "button"; b.className = "btn btn-sm"; b.textContent = "Switch on";
    b.addEventListener("click", takeOver);
  }
}
async function takeOver() {
  if (!confirm("Only do this if the NUC is down and will be for a while.\n\nThe standby will accept changes, and the NUC won't until you hand back. Anything saved on the NUC since the last copy isn't here.\n\nSwitch the standby on?")) return;
  var res;
  try { res = await getSupabase().rpc("standby_take_over"); } catch (e) { res = { error: e }; }
  if (res.error) { toast("Couldn't switch on the standby (" + errMessage(res.error) + ").", 8000); return; }
  await checkStandby();
  toast("The standby is switched on. You can make changes here now.", 6000);
}
if (hasStandbySwitch()) {
  setInterval(checkStandby, 30000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") checkStandby(); });
}
