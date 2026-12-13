// Admin page "Analiza podataka": three tabs (Učesnici radionica, Prodaja, Kupci). The numbers come from server/analytics.js;
// the charts are drawn by js/admin-charts.js. Each tab loads its data when it is opened first.
const TABS = ["workshops", "sales", "buyers"];
const loaded = {};   // which tabs already have their data

// 2027-01-15 -> 15.01.2027.
function formatDate(isoDate) {
  return isoDate.split("-").reverse().join(".") + ".";
}
// 2026-12 -> 12.2026
function formatMonth(month) {
  return month.split("-").reverse().join(".");
}
function euro(value) {
  return `€${Math.round(value * 100) / 100}`;
}
// Lower case without accents (č = c, đ = d), so "cvece" finds "Cveće".
function plain(text) {
  return String(text ?? "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");
}
// A workshop name or a date in a gentle color (css/admin-analytics.css).
const workshopName = (title) => `<span class="hl hl-workshop">${escapeHtml(title)}</span>`;
const dateTag = (isoDate) => (isoDate ? `<span class="hl hl-date">${formatDate(isoDate)}</span>` : '<span class="hl hl-nodate">datum nije upisan</span>');

function tableHtml(headers, rows) {
  return `<div class="table-scroll"><table class="analytics-table">
    <thead><tr>${headers.map(([label, cls]) => `<th${cls ? ` class="${cls}"` : ""}>${label}</th>`).join("")}</tr></thead>
    <tbody>${rows.join("")}</tbody></table></div>`;
}

// ---- Tabs ----
function showTab(name) {
  if (!TABS.includes(name)) name = TABS[0];
  for (const tab of TABS) {
    document.getElementById(`panel-${tab}`).hidden = tab !== name;
    document.getElementById(`tab-${tab}`).setAttribute("aria-selected", String(tab === name));
  }
  history.replaceState(null, "", `#${name}`);
  if (!loaded[name]) {
    loaded[name] = true;
    loaders[name]().catch(() => {
      loaded[name] = false;
      showAdminMessage("Nije moguće učitati podatke.", "error");
    });
  }
}
document.querySelector(".analytics-tabs").addEventListener("click", (e) => {
  const tab = e.target.closest("button[data-tab]");
  if (tab) showTab(tab.dataset.tab);
});

// ---- Učesnici radionica: every person who applied, by workshop and round ----
const workshopSearch = document.getElementById("workshop-search");
const workshopFilter = document.getElementById("workshop-filter");
const hideCancelled = document.getElementById("workshop-hide-cancelled");
let workshopData = [];
const roundOpen = new Map();   // "<workshop id>:<round>" -> unfolded or not (the current round starts unfolded; kept when the filters redraw)

const PERSON_TAGS = {
  accepted: '<span class="order-status pay-paid">Prijavljen/a</span>',
  reserved: '<span class="order-status pay-unpaid">Čeka plaćanje</span>',
  cancelled: '<span class="order-status pay-expired">Otkazano</span>',
};

function renderWorkshopReport() {
  const term = plain(workshopSearch.value.trim());
  const matches = (person) =>
    (!hideCancelled.checked || person.status !== "cancelled") &&
    (!term || plain([person.name, person.email, person.phone, person.order_id].join(" ")).includes(term));

  const shown = workshopData.filter((workshop) => !workshopFilter.value || workshop.id === workshopFilter.value);
  const everyone = shown.flatMap((workshop) => workshop.rounds.flatMap((round) => round.people)).filter((p) => p.status === "accepted");
  document.getElementById("workshop-summary").innerHTML =
    `<span class="hl hl-pink">Ukupno prijava (plaćenih mesta): ${everyone.length}</span>`;

  document.getElementById("workshop-report").innerHTML = shown.map((workshop) => `
    <div class="analytics-block">
      <h3>${workshopName(workshop.title)}</h3>
      ${workshop.rounds.map((round) => {
        const people = round.people.filter(matches);
        const paid = round.people.filter((p) => p.status === "accepted").length;
        const key = `${workshop.id}:${round.round}`;
        return `
          <details class="round-block" data-key="${escapeHtml(key)}"${roundOpen.get(key) ?? round.current ? " open" : ""}>
            <summary>Termin ${round.round} ${dateTag(round.date)}${round.current ? " (aktuelni)" : ""} <span class="muted">(plaćenih mesta: ${paid})</span></summary>
            ${people.length ? tableHtml(
              [["Ime i prezime"], ["E-mail"], ["Telefon"], ["Porudžbina", "number"], ["Status"], ["Prijavljeno"]],
              people.map((p) => `<tr>
                <td>${escapeHtml(p.name)}</td>
                <td><a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a></td>
                <td><a href="tel:${escapeHtml(p.phone)}">${escapeHtml(p.phone)}</a></td>
                <td class="number">${p.order_id ? `#${p.order_id}` : "—"}</td>
                <td>${PERSON_TAGS[p.status] || escapeHtml(p.status)}</td>
                <td>${formatUtcTime(p.created_at)}</td></tr>`)
            ) : '<p class="muted">Nema osoba za prikaz.</p>'}
          </details>`;
      }).join("")}
    </div>`).join("") || '<p class="muted">Nema radionica.</p>';
}

async function loadWorkshops() {
  workshopData = await adminRequest("/api/admin/analytics/workshops");
  workshopFilter.innerHTML = '<option value="">Sve</option>' + workshopData.map((w) => `<option value="${escapeHtml(w.id)}">${escapeHtml(w.title)}</option>`).join("");
  renderWorkshopReport();
}
for (const control of [workshopSearch, workshopFilter, hideCancelled]) control.addEventListener("input", renderWorkshopReport);
// Remember which terms the admin unfolded or folded ("toggle" does not bubble, so it is listened for while it travels down).
document.getElementById("workshop-report").addEventListener("toggle", (e) => {
  if (e.target.matches("details.round-block")) roundOpen.set(e.target.dataset.key, e.target.open);
}, true);

// ---- Prodaja: products and workshops, with charts ----
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "avg", "sep", "okt", "nov", "dec"];
const MONTH_FULL = ["Januar", "Februar", "Mart", "April", "Maj", "Jun", "Jul", "Avgust", "Septembar", "Oktobar", "Novembar", "Decembar"];
const salesYear = document.getElementById("sales-year");
const salesMonth = document.getElementById("sales-month");
const salesKind = document.getElementById("sales-kind");
let perMonth = [];   // the money per month of all time
let perDay = [];     // the money per day of the chosen month (empty when no month is chosen)

// One chart column from a { products, workshops } row (or none = 0). kind: "all" (two colors in one column), "products" or "workshops".
function salesColumn(label, row, kind, selected) {
  const value = row ? (kind === "all" ? row.products + row.workshops : row[kind]) : 0;
  const column = { label, value: Math.round(value * 100) / 100, selected };
  if (kind === "all") column.parts = [{ value: row ? row.products : 0, tone: "", name: "Proizvodi" }, { value: row ? row.workshops : 0, tone: "green", name: "Radionice" }];
  return column;
}

// The two charts: the months of the chosen year (the chosen month is outlined) and, when a month is chosen, its days.
function renderCharts() {
  const year = salesYear.value;
  const month = salesMonth.value;
  const kind = salesKind.value;
  const tone = kind === "workshops" ? "green" : "";
  // The legend is always there (only invisible when one kind is shown), so the charts do not change size.
  const legend = `<p class="chart-legend${kind === "all" ? "" : " chart-legend-hidden"}"><span class="legend-dot"></span> Proizvodi <span class="legend-dot legend-green"></span> Radionice</p>`;

  const columns = MONTH_NAMES.map((name, i) =>
    salesColumn(name, perMonth.find((m) => m.month === `${year}-${String(i + 1).padStart(2, "0")}`), kind, month === String(i + 1)));
  const shown = month ? [columns[Number(month) - 1]] : columns;
  document.getElementById("sales-year-total").textContent =
    `${month ? `${MONTH_FULL[Number(month) - 1]} ${year}.` : `Ukupno u ${year}. godini`}: ${euro(shown.reduce((n, c) => n + c.value, 0))}`;
  document.getElementById("sales-months").innerHTML = legend + columnChartHtml(columns, euro, tone);

  document.getElementById("sales-days-title").textContent = month ? `Prodaja po danima · ${MONTH_FULL[Number(month) - 1]} ${year}.` : "Prodaja po danima";
  document.getElementById("sales-days").innerHTML = month
    ? legend + columnChartHtml(perDay.map((d) => salesColumn(String(d.day), d, kind, false)), euro, tone, true)
    : `${legend}<p class="muted">Izaberite mesec da vidite prodaju po danima.</p>`;
  document.getElementById("sales-period").textContent =
    `Proizvodi i radionice ispod prikazuju: ${month ? `${MONTH_FULL[Number(month) - 1]} ${year}.` : `${year}. godinu`}`;
}

// Two charts side by side (pieces and revenue) and a table, for products or for workshops.
function salesSectionHtml(title, list, totals, tone, tableHeaders, tableRow) {
  const top = list.filter((e) => e.sold > 0).slice(0, 8);
  const byRevenue = [...list].filter((e) => e.revenue > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  return `
    <h3>${title}</h3>
    <div class="stat-row">
      <div class="stat"><strong>${totals.pieces}</strong>komada prodato</div>
      <div class="stat"><strong>${euro(totals.revenue)}</strong>prihod</div>
      <div class="stat"><strong>${list.filter((e) => e.sold > 0).length}</strong>prodato bar jednom</div>
    </div>
    <div class="chart-pair">
      <section class="chart-card"><h4>Najprodavanije (komada)</h4>${barChartHtml(top.map((e) => ({ label: e.name, value: e.sold })), (v) => `${v} kom`, tone)}</section>
      <section class="chart-card"><h4>Prihod</h4>${barChartHtml(byRevenue.map((e) => ({ label: e.name, value: e.revenue })), euro, tone)}</section>
    </div>
    ${list.length ? tableHtml(tableHeaders, list.map(tableRow)) : '<p class="muted">Još nema porudžbina.</p>'}`;
}

// Asks the server for the chosen period and draws everything. The year list comes from the months that have sales.
async function loadSales() {
  const params = new URLSearchParams({ year: salesYear.value || String(new Date().getFullYear()) });
  if (salesMonth.value) params.set("month", salesMonth.value);
  const { products, workshops, per_month, per_day } = await adminRequest(`/api/admin/analytics/sales?${params}`);
  perMonth = per_month;
  perDay = per_day;

  document.getElementById("sales-stats").innerHTML = `
    <div class="stat"><strong>${euro(products.totals.revenue + workshops.totals.revenue)}</strong>ukupan prihod</div>
    <div class="stat"><strong>${euro(products.totals.revenue)}</strong>od proizvoda</div>
    <div class="stat"><strong>${euro(workshops.totals.revenue)}</strong>od radionica</div>`;

  // Years that have sales (the chosen and the current year too), newest first.
  const chosen = salesYear.value || String(new Date().getFullYear());
  const years = [...new Set([String(new Date().getFullYear()), chosen, ...perMonth.map((m) => m.month.slice(0, 4))])].sort().reverse();
  salesYear.innerHTML = years.map((year) => `<option value="${year}">${year}</option>`).join("");
  salesYear.value = chosen;
  renderCharts();

  document.getElementById("sales-products").innerHTML = salesSectionHtml(
    "Proizvodi", products.list, products.totals, "",
    [["Proizvod"], ["Prodato", "number"], ["Prihod", "number"], ["Porudžbina", "number"], ["Otkazano (kom)", "number"], ["Na stanju", "number"]],
    (p) => `<tr>
      <td>${escapeHtml(p.name)}${p.deleted ? ' <span class="muted">(obrisan)</span>' : ""}</td>
      <td class="number">${p.sold}</td><td class="number">${euro(p.revenue)}</td><td class="number">${p.orders}</td>
      <td class="number">${p.cancelled}</td><td class="number">${p.in_stock === null ? "—" : p.in_stock}</td></tr>`);

  document.getElementById("sales-workshops").innerHTML = salesSectionHtml(
    "Radionice", workshops.list, workshops.totals, "green",
    [["Radionica"], ["Prodato mesta", "number"], ["Prihod", "number"], ["Porudžbina", "number"], ["Otkazano mesta", "number"]],
    (w) => `<tr>
      <td>${escapeHtml(w.name)}</td>
      <td class="number">${w.sold}</td><td class="number">${euro(w.revenue)}</td><td class="number">${w.orders}</td><td class="number">${w.cancelled}</td></tr>`) + `
    <h4>Popunjenost po terminima</h4>
    ${workshops.rounds.length ? tableHtml(
      [["Radionica"], ["Termin", "number"], ["Datum"], ["Popunjeno", "number"]],
      workshops.rounds.map((r) => `<tr>
        <td>${escapeHtml(r.title)}</td><td class="number">${r.round}${r.current ? " (aktuelni)" : ""}</td>
        <td>${dateTag(r.date)}</td><td class="number">${r.paid}/${r.places}</td></tr>`)
    ) : '<p class="muted">Nema radionica.</p>'}`;
}
salesMonth.innerHTML = '<option value="">Svi meseci</option>' + MONTH_FULL.map((name, i) => `<option value="${i + 1}">${name}</option>`).join("");
// A new period needs new numbers from the server; the "Prikaz" choice only changes the charts.
for (const control of [salesYear, salesMonth]) control.addEventListener("input", () => loadSales().catch(() => showAdminMessage("Nije moguće učitati podatke.", "error")));
salesKind.addEventListener("input", renderCharts);

// ---- Kupci: sorted by what they bought or cancelled ----
const buyerSearch = document.getElementById("buyer-search");
const buyerSort = document.getElementById("buyer-sort");
const buyerDirection = document.getElementById("buyer-direction");
let buyerData = [];

function renderBuyers() {
  const term = plain(buyerSearch.value.trim());
  const key = buyerSort.value;
  const direction = buyerDirection.value === "asc" ? 1 : -1;
  const shown = buyerData
    .filter((b) => !term || plain([b.name, b.email, b.phone].join(" ")).includes(term))
    .sort((a, b) => (key === "name" || key === "last_order" ? String(a[key]).localeCompare(String(b[key]), "sr") : a[key] - b[key]) * direction
      || a.name.localeCompare(b.name, "sr"));

  document.getElementById("buyer-summary").textContent =
    `Kupaca: ${shown.length}${shown.length < buyerData.length ? ` od ${buyerData.length}` : ""}. Kupac je prepoznat po e-mail adresi.`;
  document.getElementById("buyer-report").innerHTML = shown.length ? tableHtml(
    [["Kupac"], ["E-mail"], ["Telefon"], ["Porudžbina", "number"], ["Potrošeno", "number"], ["Otkazano", "number"], ["Vrednost otkazanog", "number"], ["Neplaćeno", "number"], ["Poslednja porudžbina"]],
    shown.map((b) => `<tr>
      <td>${escapeHtml(b.name)}</td>
      <td><a href="mailto:${escapeHtml(b.email)}">${escapeHtml(b.email)}</a></td>
      <td><a href="tel:${escapeHtml(b.phone)}">${escapeHtml(b.phone)}</a></td>
      <td class="number">${b.orders}</td><td class="number">${euro(b.spent)}</td>
      <td class="number">${b.cancelled}</td><td class="number">${euro(b.cancelled_value)}</td><td class="number">${b.unpaid}</td>
      <td>${b.last_order ? formatUtcTime(b.last_order) : "—"}</td></tr>`)
  ) : '<p class="muted">Nema kupaca za prikaz.</p>';
}

async function loadBuyers() {
  buyerData = await adminRequest("/api/admin/analytics/buyers");
  renderBuyers();
}
for (const control of [buyerSearch, buyerSort, buyerDirection]) control.addEventListener("input", renderBuyers);

const loaders = { workshops: loadWorkshops, sales: loadSales, buyers: loadBuyers };
showTab(location.hash.slice(1));
