// Test payment page: shows what must be paid, counts down the time left, sends the (test) card
// to the server (server/routes/payment.js) and shows the result. The payment is found by ?ref=<reference> in the address.
const reference = new URLSearchParams(location.search).get("ref");
const form = document.getElementById("pay-form");
let timerId;

// Shows exactly one of the sections: "pay-box", "pay-done" or "pay-expired".
function showOnly(id) {
  clearInterval(timerId);
  localStorage.removeItem(PENDING_PAYMENT_KEY);   // nothing waits for payment any more (paid, or cancelled in time)
  if (id === "pay-done") localStorage.removeItem(CART_KEY);   // paid: now the cart is emptied
  if (id === "pay-box") localStorage.setItem(PENDING_PAYMENT_KEY, JSON.stringify({ reference, url: location.pathname + location.search }));
  document.getElementById("pay-loading").hidden = true;
  for (const section of ["pay-box", "pay-done", "pay-expired"]) document.getElementById(section).hidden = section !== id;
}

// Counts down the seconds left; at zero the order is cancelled by the server.
function startTimer(seconds) {
  const deadline = Date.now() + seconds * 1000;
  const label = document.getElementById("pay-timer");
  function tick() {
    const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    label.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (left === 0) { showOnly("pay-expired"); showMessage("", "info"); }
  }
  tick();
  timerId = setInterval(tick, 1000);
}

async function loadPayment() {
  const response = await fetch(`/api/payments/${encodeURIComponent(reference)}`);
  if (!response.ok) throw new Error(response.status);
  const payment = await response.json();
  if (payment.payment_status === "paid") return showOnly("pay-done");
  if (!["unpaid", "failed"].includes(payment.payment_status) || payment.seconds_left === 0) return showOnly("pay-expired");

  document.getElementById("pay-order").textContent = payment.order_id;
  document.getElementById("pay-total").textContent = `€${payment.total}`;
  showOnly("pay-box");
  startTimer(payment.seconds_left);
}
loadPayment().catch(() => {
  document.getElementById("pay-loading").textContent = "Plaćanje nije pronađeno ili server nije dostupan.";
});

// While typing: the card number gets a space after every 4 digits, the expiry date a slash after the month.
// Only digits are kept. (The slash appears with the 3rd digit, so Backspace can still delete it.)
form.elements.card.addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/\D/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ");
});
form.elements.expiry.addEventListener("input", (e) => {
  const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
  e.target.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
});
form.elements.cvc.addEventListener("input", (e) => {
  e.target.value = e.target.value.replace(/\D/g, "");
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showMessage("Plaćanje je u toku…", "info");
  let response;
  try {
    response = await fetch(`/api/payments/${encodeURIComponent(reference)}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ card: form.elements.card.value, expiry: form.elements.expiry.value, cvc: form.elements.cvc.value }),
    });
  } catch {
    showMessage("Server nije dostupan. Pokušajte ponovo.", "error");
    return;
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) {
    showOnly("pay-done");
    showMessage("Plaćanje je uspešno.", "ok");
  } else if (response.status === 410) {
    showOnly("pay-expired");
    showMessage(data.error, "error");
  } else {
    showMessage(data.error || "Došlo je do greške. Pokušajte ponovo.", "error");
  }
});
