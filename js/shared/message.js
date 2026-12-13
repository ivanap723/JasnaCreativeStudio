// Big pop-up message at the top of the screen, so a result ("Hvala!", an error...) cannot be missed.
// Shown in the page's <p id="form-status" role="status"> (or another element, see boxId). Styles: .message in css/base/base.css.
// kind: "ok" (done), "error" (could not be done), "warning" or "info" (working on it).
let messageTimer;
function showMessage(text, kind = "info", boxId = "form-status") {
  const box = document.getElementById(boxId);
  clearTimeout(messageTimer);
  box.className = "";
  box.textContent = text;
  if (!text) return;
  void box.offsetWidth;   // lets the pop-up animation start again for every message
  box.className = `message message-${kind}`;
  if (kind !== "info") messageTimer = setTimeout(() => showMessage("", "info", boxId), 10000);   // disappears after 10 s
}
