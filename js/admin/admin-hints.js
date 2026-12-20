// Admin help: hold the mouse over a button for 3 seconds and a small text explains what the button will do.
// It works for buttons drawn later too (the boards are redrawn often), so it listens on the whole page.
// To explain a new button: add a line to HINTS and give the button the matching data attribute (see hintFor).
const HINT_DELAY_MS = 3000;

const HINTS = {
  // Orders board: the button's new status (data-status)
  ready: "Označava porudžbinu kao spremnu. Kupac dobija e-mail. Porudžbine plaćene karticom mogu biti spremne tek nakon uspešnog plaćanja.",
  pending: "Vraća porudžbinu među poručene. Ovo je ispravka, kupac ne dobija e-mail.",
  completed: "Označava porudžbinu kao dostavljenu ili preuzetu i zatvara je. Kupac dobija e-mail sa zahvalnicom.",
  cancelled: "Otkazuje celu porudžbinu: proizvodi se vraćaju na stanje, mesta na radionici se oslobađaju, a plaćeni iznos koji već nije vraćen vraća se na karticu. Kupac dobija e-mail. Ne može se poništiti.",
  // Workshops board: the button's new status (data-status)
  finished: "Radionica više ne prima prijave, a javna strana kaže da nije dostupna.",
  active: "Ponovo otvara radionicu: počinje nova runda i mesta se broje ispočetka (stare prijave ostaju u evidenciji).",
  // Other buttons
  "remove-workshop": "Uklanja samo ovo mesto na radionici: mesto se oslobađa, vraća se cena tog mesta, a osoba dobija e-mail. Ostale stavke ostaju; ako je ovo poslednja stavka, porudžbina se otkazuje.",
  "remove-signup": "Uklanja ovu osobu sa liste: mesto se oslobađa, vraća se cena tog mesta (ako je plaćeno karticom) i osoba dobija e-mail. Ako je to jedina stavka porudžbine, porudžbina se otkazuje.",
  "add-workshop": "Otvara obrazac za novu radionicu. Nova radionica odmah ide u kolonu Završena dok je ne vratite u aktivne sa datumom.",
  "remove-workshop-photo": "Uklanja ovu sliku sa radionice (radionica mora zadržati najmanje 4 slike).",
  "edit-workshop": "Otvara obrazac za izmenu naziva, broja mesta, cene, lokacije i opisa radionice. Radionica ostaje u istoj koloni. Ovde se menjaju i slike.",
  "save-date": "Čuva datum ovog termina radionice. Datum se prikazuje na sajtu i u analizi podataka. Prazno polje briše datum.",
  toggle: "Otvara ili zatvara spisak osoba koje su kupile mesto na ovoj radionici.",
  save: "Čuva izmene ovog proizvoda (naziv, dimenzije, opis, cena, količina, vidljivost na sajtu).",
  delete: "Briše proizvod. Stare porudžbine zadržavaju njegov naziv. Ne može se poništiti.",
  "remove-product-photo": "Uklanja ovu sliku proizvoda (proizvod može ostati i bez slike).",
  "save-service": "Čuva naziv, opise i vidljivost ove usluge na sajtu (prikazana je samo ako ima bar jednu sliku).",
  "delete-service": "Briše uslugu i njene slike sa sajta. Ne može se poništiti.",
  "remove-service-photo": "Uklanja ovu sliku usluge (prikazana usluga mora zadržati bar jednu).",
  "add-service": "Dodaje novu uslugu koja je sakrivena dok je ne popunite, dodate sliku i sačuvate.",
  "add-product": "Dodaje novi prazan proizvod koji popunjavate i čuvate.",
};

// The hint key of a button, or "" when it has none.
function hintFor(button) {
  const d = button.dataset;
  if (d.removeWorkshop !== undefined) return "remove-workshop";
  if (d.removeSignup !== undefined) return "remove-signup";
  if (d.editWorkshop !== undefined) return "edit-workshop";
  if (d.removeWorkshopPhoto !== undefined) return "remove-workshop-photo";
  if (d.removeServicePhoto !== undefined) return "remove-service-photo";
  if (d.removeProductPhoto !== undefined) return "remove-product-photo";
  if (d.toggle !== undefined) return "toggle";
  if (d.saveDate !== undefined) return "save-date";
  if (d.action) return d.action;
  if (d.status) return d.status;
  return button.id;
}

const hintBox = document.createElement("div");
hintBox.className = "admin-hint";
hintBox.setAttribute("role", "tooltip");
hintBox.hidden = true;
document.body.appendChild(hintBox);

let hintTimer = null;
let hintButton = null;

function hideHint() {
  clearTimeout(hintTimer);
  hintTimer = null;
  hintButton = null;
  hintBox.hidden = true;
}

// Shows the hint under the button (above it when there is no room), kept inside the screen.
function showHint(button, text) {
  if (!button.isConnected) return;   // the board was redrawn meanwhile
  hintBox.textContent = text;
  hintBox.hidden = false;
  const rect = button.getBoundingClientRect();
  const box = hintBox.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, rect.left + rect.width / 2 - box.width / 2), window.innerWidth - box.width - margin);
  const below = rect.bottom + margin;
  const top = below + box.height > window.innerHeight ? Math.max(margin, rect.top - box.height - margin) : below;
  hintBox.style.left = `${left}px`;
  hintBox.style.top = `${top}px`;
}

document.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse") return;   // a touch screen has no hovering
  const button = e.target.closest("button");
  if (!button || button === hintButton) return;
  hideHint();
  const text = HINTS[hintFor(button)];
  if (!text) return;
  hintButton = button;
  hintTimer = setTimeout(() => showHint(button, text), HINT_DELAY_MS);
});

document.addEventListener("pointerout", (e) => {
  if (hintButton && !hintButton.contains(e.relatedTarget)) hideHint();
});
document.addEventListener("pointerdown", hideHint);
document.addEventListener("keydown", hideHint);
window.addEventListener("scroll", hideHint, true);
