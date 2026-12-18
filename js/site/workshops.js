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
    // Full or finished: no date on the card, just "/".
    const dateText = card.querySelector("[data-workshop-date]");
    dateText.textContent = status !== "active" ? "/" : date ? date.split("-").reverse().join(".") + "." : "biće naknadno objavljen";
  } catch {
    card.hidden = true;   // server not reachable: no half-empty card
  }
});
