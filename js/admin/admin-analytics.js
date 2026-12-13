// Admin page "Analiza podataka": three tabs (Učesnici radionica, Prodaja, Kupci). The numbers come from server/routes/analytics.js;
// the charts are drawn by js/admin/admin-charts.js. Each tab loads its data when it is opened first.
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
// A workshop name or a date in a gentle color (css/admin/admin-analytics.css).
const workshopName = (title) => `<span class="hl hl-workshop">${escapeHtml(title)}</span>`;
const dateTag = (isoDate) => (isoDate ? `<span class="hl hl-date">${formatDate(isoDate)}</span>` : '<span class="hl hl-nodate">datum nije upisan</span>');

// Every table can be sorted by clicking a column name (again = the other direction). headers = [[label, class, sortable (default true)]].
// id names the table so its sorting is remembered when the page redraws it; a cell can carry data-sort (a date, a count) to sort by it instead of its text.
function tableHtml(headers, rows, id = "") {
  return `<div class="table-scroll"><table class="analytics-table"${id ? ` data-table-id="${escapeHtml(id)}"` : ""}>
    <thead><tr>${headers.map(([label, cls, sortable = true], i) => `<th${cls ? ` class="${cls}"` : ""}>${sortable ? `<button type="button" class="sort-button" data-col="${i}">${label}</button>` : label}</th>`).join("")}</tr></thead>
    <tbody>${rows.join("")}</tbody></table></div>`;
}

const tableSorts = new Map([["products", { col: 1, dir: -1 }], ["workshops", { col: 1, dir: -1 }], ["workshops-asked", { col: 1, dir: -1 }], ["asked", { col: 1, dir: -1 }], ["rounds", { col: 3, dir: -1 }]]);   // table id -> { col, dir } (dir 1 = smallest first)

// What a cell is sorted by: a number when it looks like one (€12.5, #7, 3/10 -> 3), otherwise its text.
function cellValue(cell) {
  const text = (cell.dataset.sort ?? cell.textContent).trim();
  if (text === "—") return -1;   // "no value" goes below real numbers
  const number = parseFloat(text.replace(/[€#%\s]/g, "").replace(",", "."));
  if (/^[€#]?\s*-?\d+([.,]\d+)?(\s*\/.*|\s*%)?$/.test(text)) return number;
  return text;
}

function sortTable(table, { col, dir }) {
  const body = table.tBodies[0];
  // A row can have a detail row after it (the orders of a buyer); they move together.
  const groups = [];
  for (const row of body.rows) {
    if (row.classList.contains("buyer-orders") && groups.length) groups[groups.length - 1].push(row);
    else groups.push([row]);
  }
  const value = (group) => cellValue(group[0].cells[col]);
  groups.sort((a, b) => {
    const x = value(a), y = value(b);
    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "sr");
    return order * dir;
  });
  body.append(...groups.flat());
  table.querySelectorAll("th").forEach((th, i) => {
    th.setAttribute("aria-sort", i === col ? (dir === 1 ? "ascending" : "descending") : "none");
    const button = th.querySelector(".sort-button");
    if (button) button.dataset.arrow = i === col ? (dir === 1 ? " ▲" : " ▼") : "";
  });
  table.dataset.sorted = `${col}:${dir}`;
}

// Tables are redrawn by the filters and tabs: each new table gets its remembered sorting again.
function restoreSorts() {
  document.querySelectorAll("table.analytics-table").forEach((table) => {
    const sort = tableSorts.get(table.dataset.tableId);
    if (sort && table.dataset.sorted !== `${sort.col}:${sort.dir}`) sortTable(table, sort);
  });
}
new MutationObserver(restoreSorts).observe(document.querySelector("main"), { childList: true, subtree: true });

document.addEventListener("click", (e) => {
  const button = e.target.closest(".sort-button");
  const table = button && button.closest("table.analytics-table");
  if (!table) return;
  const col = Number(button.dataset.col);
  const old = tableSorts.get(table.dataset.tableId) || (table.dataset.sorted ? { col: Number(table.dataset.sorted.split(":")[0]), dir: Number(table.dataset.sorted.split(":")[1]) } : null);
  // A new column starts with the biggest first for numbers and A to Z for text.
  const first = table.tBodies[0].rows.length ? cellValue(table.tBodies[0].rows[0].cells[col]) : "";
  const sort = old && old.col === col ? { col, dir: -old.dir } : { col, dir: typeof first === "number" ? -1 : 1 };
  if (table.dataset.tableId) tableSorts.set(table.dataset.tableId, sort);
  sortTable(table, sort);
});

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
                <td data-sort="${escapeHtml(p.created_at)}">${formatUtcTime(p.created_at)}</td></tr>`),
              `people:${key}`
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
let salesDay = "";   // the chosen day of the chosen month ("" = the whole month)
let perDay = [];     // the money per day of the chosen month (empty when no month is chosen)

// One chart column from a { products, workshops } row (or none = 0). kind: "all" (two colors in one column), "products" or "workshops".
function salesColumn(label, row, kind, selected, key) {
  const value = row ? (kind === "all" ? row.products + row.workshops : row[kind]) : 0;
  const column = { label, value: Math.round(value * 100) / 100, selected, key };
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
    salesColumn(name, perMonth.find((m) => m.month === `${year}-${String(i + 1).padStart(2, "0")}`), kind, month === String(i + 1), String(i + 1)));
  const dayText = salesDay ? `${salesDay}. ${MONTH_FULL[Number(month) - 1]} ${year}.` : "";
  const shown = month ? [columns[Number(month) - 1]] : columns;
  const dayRow = salesDay ? perDay.find((d) => String(d.day) === salesDay) : null;
  document.getElementById("sales-year-total").textContent = salesDay
    ? `${dayText}: ${euro(salesColumn("", dayRow, kind, false).value)}`
    : `${month ? `${MONTH_FULL[Number(month) - 1]} ${year}.` : `Ukupno u ${year}. godini`}: ${euro(shown.reduce((n, c) => n + c.value, 0))}`;
  document.getElementById("sales-months").innerHTML = legend + columnChartHtml(columns, euro, tone);

  document.getElementById("sales-days-title").textContent = month ? `Prodaja po danima · ${MONTH_FULL[Number(month) - 1]} ${year}.` : "Prodaja po danima";
  document.getElementById("sales-days").innerHTML = month
    ? legend + columnChartHtml(perDay.map((d) => salesColumn(String(d.day), d, kind, String(d.day) === salesDay, String(d.day))), euro, tone, true)
      + (salesDay ? '<p><button class="button" type="button" data-whole-month>Prikaži ceo mesec</button></p>' : '<p class="muted">Kliknite na dan da vidite samo njegovu prodaju.</p>')
    : `${legend}<p class="muted">Izaberite mesec da vidite prodaju po danima.</p>`;
  document.getElementById("sales-period").textContent =
    `Proizvodi i radionice ispod prikazuju: ${salesDay ? dayText : month ? `${MONTH_FULL[Number(month) - 1]} ${year}.` : `${year}. godinu`}`;
}

const chartsOpen = new Map();   // section id -> are its charts unfolded (kept when the page redraws)
let salesData = null;           // the last answer of the server

// Numbers on top, the table and (hidden at first) two charts, for products or for workshops.
function salesSectionHtml(id, title, list, totals, tone, columns, tableRow) {
  const top = list.filter((e) => e.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 8);
  const byRevenue = [...list].filter((e) => e.revenue > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  return `
    <h3><span>${title}</span></h3>
    <p class="sales-figures">
      <span>Komada prodato: <strong class="hl-${tone || "pink"}">${totals.pieces}</strong></span>
      <span>Prihod: <strong class="hl-${tone || "pink"}">${euro(totals.revenue)}</strong></span>
    </p>
    ${list.length ? tableHtml(columns, list.map(tableRow), id) : '<p class="muted">Još nema porudžbina.</p>'}
    <details class="chart-toggle" data-section="${id}"${chartsOpen.get(id) ? " open" : ""}>
      <summary>Prikaži grafikone</summary>
      <div class="chart-pair">
        <section class="chart-card"><h4>Najprodavanije (komada)</h4>${barChartHtml(top.map((e) => ({ label: e.name, value: e.sold })), (v) => `${v} kom`, tone)}</section>
        <section class="chart-card"><h4>Prihod</h4>${barChartHtml(byRevenue.map((e) => ({ label: e.name, value: e.revenue })), euro, tone)}</section>
      </div>
    </details>`;
}

// Products people asked to be told about when sold out: every product ever asked for, the most asked first (all time, not only the chosen period; the server sorts them).
function askedHtml(asked) {
  return `<h4>Traženi proizvodi (obaveštenje kada bude dostupno)</h4>
    ${asked.length ? tableHtml(
      [["Proizvod"], ["Traženo", "number"], ["Čeka obaveštenje", "number"], ["Na stanju", "number"]],
      asked.map((e) => `<tr><td>${escapeHtml(e.name)}</td><td class="number">${e.asked}</td><td class="number">${e.waiting}</td><td class="number">${e.in_stock}</td></tr>`),
      "asked"
    ) : '<p class="muted">Još niko nije tražio obaveštenje.</p>'}`;
}

// Asks the server for the chosen period and draws everything. The year list comes from the months that have sales.
async function loadSales() {
  const params = new URLSearchParams({ year: salesYear.value || String(new Date().getFullYear()) });
  if (salesMonth.value) params.set("month", salesMonth.value);
  if (salesMonth.value && salesDay) params.set("day", salesDay);
  const { products, workshops, per_month, per_day } = await adminRequest(`/api/admin/analytics/sales?${params}`);
  perMonth = per_month;
  perDay = per_day;

  // One horizontal bar split into products (pink) and workshops (green); the widths are their share of the total revenue.
  // The numbers on top are for the whole chosen year (the month filter only changes what is below), so they come from the months of that year.
  const yearMonths = perMonth.filter((m) => m.month.startsWith(`${params.get("year")}-`));
  const productRevenue = yearMonths.reduce((n, m) => n + m.products, 0);
  const workshopRevenue = yearMonths.reduce((n, m) => n + m.workshops, 0);
  const totalRevenue = productRevenue + workshopRevenue;
  const share = (value) => (totalRevenue > 0 ? (value / totalRevenue) * 100 : 0);
  document.getElementById("sales-stats").innerHTML = `
    <p class="split-total">Ukupan prihod u ${params.get("year")}. godini: <strong>${euro(totalRevenue)}</strong></p>
    <div class="split-bar" role="img" aria-label="Proizvodi ${euro(productRevenue)}, radionice ${euro(workshopRevenue)}">
      ${totalRevenue > 0 ? `<span class="split-part split-pink" style="width:${share(productRevenue)}%"></span><span class="split-part split-green" style="width:${share(workshopRevenue)}%"></span>` : ""}
    </div>
    <div class="split-legend">
      <span><i class="legend-dot"></i>od proizvoda <strong class="hl-pink">${euro(productRevenue)}</strong> (${Math.round(share(productRevenue))}%)</span>
      <span><i class="legend-dot legend-green"></i>od radionica <strong class="hl-green">${euro(workshopRevenue)}</strong> (${Math.round(share(workshopRevenue))}%)</span>
    </div>`;

  // Years that have sales (the chosen and the current year too), newest first.
  const chosen = salesYear.value || String(new Date().getFullYear());
  const years = [...new Set([String(new Date().getFullYear()), chosen, ...perMonth.map((m) => m.month.slice(0, 4))])].sort().reverse();
  salesYear.innerHTML = years.map((year) => `<option value="${year}">${year}</option>`).join("");
  salesYear.value = chosen;
  renderCharts();

  salesData = { products, workshops };
  renderSalesSections();
}

// Draws the Proizvodi and Radionice sections from the last answer (also used when a table is sorted, without asking the server again).
// Where a workshop is on the admin board (server/routes/workshops.js: workshopStatus).
const WORKSHOP_STATE = { active: "Aktivna", full: "Popunjena", finished: "Završena" };

function renderSalesSections() {
  const { products, workshops } = salesData;
  document.getElementById("sales-products").innerHTML = salesSectionHtml(
    "products", "Proizvodi", products.list, products.totals, "",
    [["Proizvod"], ["Prodato", "number"], ["Prihod", "number"], ["Porudžbina", "number"], ["Otkazano (kom)", "number"], ["Na stanju", "number"]],
    (p) => `<tr>
      <td>${escapeHtml(p.name)}${p.deleted ? ' <span class="muted">(obrisan)</span>' : ""}</td>
      <td class="number">${p.sold}</td><td class="number">${euro(p.revenue)}</td><td class="number">${p.orders}</td>
      <td class="number">${p.cancelled}</td><td class="number">${p.in_stock === null ? "—" : p.in_stock}</td></tr>`)
    + askedHtml(products.asked);

  document.getElementById("sales-workshops").innerHTML = salesSectionHtml(
    "workshops", "Radionice", workshops.list, workshops.totals, "green",
    [["Radionica"], ["Prodato mesta", "number"], ["Prihod", "number"], ["Porudžbina", "number"], ["Otkazano mesta", "number"]],
    (w) => `<tr>
      <td>${escapeHtml(w.name)}</td>
      <td class="number">${w.sold}</td><td class="number">${euro(w.revenue)}</td><td class="number">${w.orders}</td><td class="number">${w.cancelled}</td></tr>`) + `
    <h4>Popunjenost po terminima</h4>
    ${workshops.rounds.length ? tableHtml(
      [["Radionica", "", false], ["Termin", "number", false], ["Datum", "", false], ["Popunjeno", "number"]],
      workshops.rounds.map((r) => `<tr>
        <td>${escapeHtml(r.title)}</td><td class="number">${r.round}${r.current ? " (aktuelni)" : ""}</td>
        <td>${dateTag(r.date)}</td><td class="number" data-sort="${r.paid}">${r.paid}/${r.places}</td></tr>`),
      "rounds"
    ) : '<p class="muted">Nema radionica.</p>'}
    <h4>Tražene radionice (obaveštenje kada bude dostupno)</h4>
    ${workshops.asked.length ? tableHtml(
      [["Radionica"], ["Traženo", "number"], ["Čeka obaveštenje", "number"], ["Stanje"]],
      workshops.asked.map((w) => `<tr><td>${escapeHtml(w.name)}</td><td class="number">${w.asked}</td><td class="number">${w.waiting}</td><td>${WORKSHOP_STATE[w.status] || escapeHtml(w.status)}</td></tr>`),
      "workshops-asked"
    ) : '<p class="muted">Još niko nije tražio obaveštenje.</p>'}`;
}

// The charts' fold state is remembered when the sections are redrawn.
for (const id of ["sales-products", "sales-workshops"]) {
  document.getElementById(id).addEventListener("toggle", (e) => { if (e.target.matches("details.chart-toggle")) chartsOpen.set(e.target.dataset.section, e.target.open); }, true);
}
salesMonth.innerHTML = '<option value="">Svi meseci</option>' + MONTH_FULL.map((name, i) => `<option value="${i + 1}">${name}</option>`).join("");
// A new period needs new numbers from the server; the "Prikaz" choice only changes the charts.
function reloadSales() { loadSales().catch(() => showAdminMessage("Nije moguće učitati podatke.", "error")); }
for (const control of [salesYear, salesMonth]) control.addEventListener("input", () => { salesDay = ""; reloadSales(); });

// Click a month column = choose that month (click it again = all months). Click a day column = only that day (again, or the button = the whole month).
function chartKey(e) { const li = e.target.closest(".column-clickable"); return li ? li.dataset.key : null; }
function chooseMonth(key) { salesMonth.value = salesMonth.value === key ? "" : key; salesDay = ""; reloadSales(); }
function chooseDay(key) { salesDay = salesDay === key ? "" : key; reloadSales(); }
document.getElementById("sales-months").addEventListener("click", (e) => { const key = chartKey(e); if (key) chooseMonth(key); });
document.getElementById("sales-days").addEventListener("click", (e) => {
  const key = chartKey(e);
  if (key) chooseDay(key);
  else if (e.target.closest("[data-whole-month]")) chooseDay(salesDay);
});
for (const id of ["sales-months", "sales-days"]) document.getElementById(id).addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".column-clickable")) { e.preventDefault(); e.target.click(); }
});
salesKind.addEventListener("input", renderCharts);

// ---- Kupci: sorted by what they bought or cancelled ----
const buyerSearch = document.getElementById("buyer-search");
const buyerSort = document.getElementById("buyer-sort");
const buyerDirection = document.getElementById("buyer-direction");
let buyerData = [];
let buyerCities = [];   // for the Excel file: the cities and the payment ways as the server sent them
let buyerWays = null;

// Same names as the lanes of the order board (admin-orders.js); colors in css/admin/admin-analytics.css.
const BUYER_ORDER_STATUS = { pending: "Poručeno", ready: "Spremno", completed: "Dostavljeno", cancelled: "Otkazano" };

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
    shown.map((b) => `<tr class="buyer-row" data-email="${escapeHtml(b.email)}" tabindex="0" aria-expanded="false" title="Klik za porudžbine">
      <td data-sort="${escapeHtml(b.name)}">▸ ${escapeHtml(b.name)}</td>
      <td><a href="mailto:${escapeHtml(b.email)}">${escapeHtml(b.email)}</a></td>
      <td><a href="tel:${escapeHtml(b.phone)}">${escapeHtml(b.phone)}</a></td>
      <td class="number">${b.orders}</td><td class="number">${euro(b.spent)}</td>
      <td class="number">${b.cancelled}</td><td class="number">${euro(b.cancelled_value)}</td><td class="number">${b.unpaid}</td>
      <td data-sort="${escapeHtml(b.last_order)}">${b.last_order ? formatUtcTime(b.last_order) : "—"}</td></tr>
      <tr class="buyer-orders" hidden><td colspan="9"><ul class="buyer-order-list">${b.order_list.slice().reverse().map((o) =>
        `<li><a href="admin-orders.html#order-${o.id}">Porudžbina #${o.id}</a> — ${formatUtcTime(o.created_at)} <span class="order-status buyer-status-${o.status}">${BUYER_ORDER_STATUS[o.status] || escapeHtml(o.status)}</span></li>`).join("")}</ul></td></tr>`),
    "buyers"
  ) : '<p class="muted">Nema kupaca za prikaz.</p>';
}

// Click (or Enter / Space) on a buyer opens or closes the list of their orders.
function toggleBuyer(row) {
  if (!row) return;
  const open = row.getAttribute("aria-expanded") !== "true";
  row.setAttribute("aria-expanded", open);
  row.nextElementSibling.hidden = !open;
  row.firstElementChild.textContent = (open ? "▾ " : "▸ ") + row.firstElementChild.textContent.slice(2);
}
const buyerReport = document.getElementById("buyer-report");
buyerReport.addEventListener("click", (e) => { if (!e.target.closest("a")) toggleBuyer(e.target.closest(".buyer-row")); });
buyerReport.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".buyer-row")) { e.preventDefault(); toggleBuyer(e.target); }
});

// Cities of the delivered orders (sold ones only), as a bar chart: the biggest first, the rest of the small ones together.
const MAX_CITIES = 10;
function renderCities(cities) {
  const named = cities.filter((c) => c.city);
  const unknown = cities.filter((c) => !c.city).reduce((n, c) => n + c.orders, 0);
  const rows = named.slice(0, MAX_CITIES).map((c) => ({ label: c.city, value: c.orders }));
  const rest = named.slice(MAX_CITIES).reduce((n, c) => n + c.orders, 0);
  if (rest) rows.push({ label: "Ostali gradovi", value: rest });
  if (unknown) rows.push({ label: "Grad nije prepoznat", value: unknown });
  document.getElementById("buyer-cities").innerHTML = pieChartHtml(rows, (v) => `${v} porudžbin${v === 1 ? "a" : "e"}`);
}

// How the sold orders were paid: online (card) or in person. Old orders without online payment only get a bar when there are some.
function renderPaymentWays(ways) {
  const rows = [{ label: "Online (karticom)", value: ways.online }, { label: "Lično / pri preuzimanju", value: ways.in_person }];
  if (ways.old) rows.push({ label: "Stare porudžbine (bez online plaćanja)", value: ways.old });
  document.getElementById("buyer-payments").innerHTML = pieChartHtml(rows, (v) => `${v} porudžbin${v === 1 ? "a" : "e"}`);
}

async function loadBuyers() {
  const [buyers, cities, ways] = await Promise.all([adminRequest("/api/admin/analytics/buyers"), adminRequest("/api/admin/analytics/cities"), adminRequest("/api/admin/analytics/payment-ways")]);
  buyerData = buyers;
  buyerCities = cities;
  buyerWays = ways;
  renderCities(cities);
  renderPaymentWays(ways);
  renderBuyers();
}
for (const control of [buyerSearch, buyerSort, buyerDirection]) control.addEventListener("input", renderBuyers);

const loaders = { workshops: loadWorkshops, sales: loadSales, buyers: loadBuyers };
showTab(location.hash.slice(1));

// ---- Export to Excel: the tables of the open tab (as filtered and sorted on the screen) plus the numbers behind its charts ----
// A text like "€12.5" or "#7" is saved as a number, anything else as text.
function excelCell(text) {
  const clean = text.replace(/\s+/g, " ").trim().replace(/^[▸▾]\s*/, "");
  return /^[€#]?\s*-?\d+(\.\d+)?$/.test(clean) ? Number(clean.replace(/[€#\s]/g, "")) : clean;
}

// The name of a table's sheet: its small title (h4), otherwise the section title and, for a workshop term, "Termin N".
function sheetNameOf(table, fallback) {
  const small = table.closest(".table-scroll")?.previousElementSibling;
  const smallTitle = small && small.tagName === "H4" ? small.textContent : "";
  if (smallTitle) return smallTitle.replace(/\s*\(.*$/, "");
  const section = table.closest(".analytics-block")?.querySelector("h3")?.textContent.trim() || fallback;
  const term = (table.closest("details")?.querySelector("summary")?.textContent.match(/Termin \d+/) || [""])[0];
  return [section, term].filter(Boolean).join(" - ");
}

function tableRows(table) {
  const header = [...table.tHead.rows[0].cells].map((th) => th.textContent.trim());
  const body = [...table.tBodies[0].rows].filter((row) => !row.classList.contains("buyer-orders"))
    .map((row) => [...row.cells].map((cell) => excelCell(cell.textContent)));
  return [header, ...body];
}

const EXPORT_TITLES = { workshops: "Učesnici radionica", sales: "Prodaja", buyers: "Kupci" };

function extraSheets(tab) {
  if (tab === "sales") {
    const year = salesYear.value;
    const sheets = [{ name: `Po mesecima ${year}`, rows: [["Mesec", "Proizvodi (€)", "Radionice (€)", "Ukupno (€)"],
      ...MONTH_FULL.map((name, i) => {
        const row = perMonth.find((m) => m.month === `${year}-${String(i + 1).padStart(2, "0")}`);
        const products = row ? row.products : 0, workshops = row ? row.workshops : 0;
        return [name, products, workshops, Math.round((products + workshops) * 100) / 100];
      })] }];
    if (salesMonth.value) sheets.push({ name: `Po danima ${MONTH_FULL[Number(salesMonth.value) - 1]}`, rows: [["Dan", "Proizvodi (€)", "Radionice (€)", "Ukupno (€)"],
      ...perDay.map((d) => [d.day, d.products, d.workshops, Math.round((d.products + d.workshops) * 100) / 100])] });
    return sheets;
  }
  if (tab === "buyers" && buyerWays) {
    return [
      { name: "Porudžbine kupaca", rows: [["Kupac", "E-mail", "Porudžbina", "Datum", "Status"],
        ...buyerData.flatMap((b) => b.order_list.map((o) => [b.name, b.email, o.id, formatUtcTime(o.created_at), BUYER_ORDER_STATUS[o.status] || o.status]))] },
      { name: "Gradovi", rows: [["Grad", "Porudžbina sa dostavom"], ...buyerCities.map((c) => [c.city || "Grad nije prepoznat", c.orders])] },
      { name: "Način plaćanja", rows: [["Način plaćanja", "Porudžbina"], ["Online (karticom)", buyerWays.online], ["Lično / pri preuzimanju", buyerWays.in_person], ["Stare porudžbine (bez online plaćanja)", buyerWays.old]] },
    ];
  }
  return [];
}

document.getElementById("export-excel").addEventListener("click", () => {
  const tab = TABS.find((name) => !document.getElementById(`panel-${name}`).hidden);
  const tables = [...document.querySelectorAll(`#panel-${tab} table.analytics-table`)];
  const sheets = [...tables.map((table) => ({ name: sheetNameOf(table, EXPORT_TITLES[tab]), rows: tableRows(table) })), ...extraSheets(tab)];
  if (!sheets.length) return showAdminMessage("Nema podataka za izvoz. Sačekajte da se podaci učitaju.", "error");
  const day = new Date().toISOString().slice(0, 10);
  downloadXlsx(`analiza-${tab}${tab === "sales" ? `-${salesYear.value}` : ""}-${day}.xlsx`, sheets);
  showAdminMessage("Excel fajl je sačuvan.", "success");
});
