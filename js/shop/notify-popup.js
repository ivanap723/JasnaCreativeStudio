// "Obavesti me kada bude dostupno" for products and workshops: a text link that opens a small pop-up above it with an
// e-mail field and "Potvrdi". The pop-up closes on a click elsewhere, on Escape, or after sending.
// notifyBoxHtml(url, doneText) returns the HTML of the link and its pop-up; put it on the page (also redrawn pages work:
// the handlers below listen on the whole document). url: where the address is sent (POST { email }).
// Needs js/shared/message.js (showMessage) and css/shop/notify.css.
function notifyBoxHtml(url, doneText) {
  const attr = (text) => String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<div class="notify-box">
    <button class="notify-link" type="button" data-notify-open aria-expanded="false">Obavesti me kada bude dostupno</button>
    <form class="notify-popup" data-notify-url="${attr(url)}" data-notify-done="${attr(doneText)}" hidden>
      <input type="email" name="email" placeholder="Vaš email" aria-label="Vaš email" maxlength="200" required>
      <button class="button" type="submit">Potvrdi</button>
    </form>
  </div>`;
}

function closeNotifyPopups(except = null) {
  document.querySelectorAll(".notify-popup:not([hidden])").forEach((popup) => {
    if (popup === except) return;
    popup.hidden = true;
    popup.parentElement.querySelector("[data-notify-open]").setAttribute("aria-expanded", "false");
  });
}

document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-notify-open]");
  if (!open) {
    if (!e.target.closest(".notify-popup")) closeNotifyPopups();
    return;
  }
  const popup = open.parentElement.querySelector(".notify-popup");
  closeNotifyPopups(popup);
  popup.hidden = !popup.hidden;
  open.setAttribute("aria-expanded", String(!popup.hidden));
  if (!popup.hidden) popup.elements.email.focus();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeNotifyPopups(); });

// "Potvrdi": the address is sent to the server, which e-mails it when the product or workshop is available again.
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-notify-url]");
  if (!form) return;
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const response = await fetch(form.dataset.notifyUrl, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.elements.email.value }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Slanje nije uspelo. Pokušajte ponovo.");
    form.elements.email.value = "";
    closeNotifyPopups();
    showMessage(form.dataset.notifyDone, "ok");
  } catch (error) {
    showMessage(error.message, "error");
  }
  button.disabled = false;
});
