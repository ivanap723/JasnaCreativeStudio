// Workshops page: every card with data-workshop="<id>" gets its title, fee and number of places from the server
// (GET /api/workshops/<id>, the data is in server/routes/workshops.js). The location is written in the HTML.
document.querySelectorAll("[data-workshop]").forEach(async (card) => {
  try {
    const response = await fetch(`/api/workshops/${card.dataset.workshop}`);
    if (!response.ok) throw new Error();
    const { title, price, places, date, status } = await response.json();
    card.querySelector("[data-workshop-title]").textContent = title;
    card.querySelector("[data-workshop-places]").textContent = places;
    card.querySelector("[data-workshop-price]").textContent = price;
    card.querySelector("[data-workshop-date]").textContent = date ? date.split("-").reverse().join(".") + "." : "biće naknadno objavljen";
    // Full or finished: "Obavesti me kada bude dostupno" under the button (js/shop/notify-popup.js).
    if (status !== "active") card.insertAdjacentHTML("beforeend", notifyBoxHtml(`/api/workshops/${encodeURIComponent(card.dataset.workshop)}/notify`, "Poslaćemo vam obaveštenje čim radionica bude dostupna."));
  } catch {
    card.hidden = true;   // server not reachable: no half-empty card
  }
});
