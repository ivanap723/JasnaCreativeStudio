## Handoff Spec: Analiza podataka (`pages/admin/admin-analytics.html`)

### Overview
Admin page (login required, same tabs on the left as the other admin pages). Read-only numbers about workshops, products and buyers. Source: `server/routes/analytics.js`, `js/admin/admin-analytics.js`, `js/admin/admin-charts.js`, `css/admin/admin-analytics.css`. The address keeps the open tab (`#workshops`, `#sales`, `#buyers`).

### What counts
- **Sale:** an order that is not cancelled and is paid by card, paid in person, or old (no online payment). Orders still waiting for the card are not counted yet.
- **Cancelled:** an order you cancelled (also one that lost its last workshop place). **Neplaćeno:** an order cancelled because it was not paid in time (not a real cancellation).

### Tab: Učesnici radionica
Every person who applied, per workshop and per round (newest first), each round a box that unfolds and folds by clicking its title "Termin N · date" (the current round, marked "(aktuelni)", starts unfolded, the others folded; what you unfolded stays when you use the filters): name, e-mail, phone, order number, status (Prijavljen/a, Čeka plaćanje, Otkazano) and time. People who never paid are not listed. Filters: search (name, e-mail, phone, order number; accents ignored), workshop, "Sakrij otkazane". A highlighted line (light pink) gives the number of paid places.

### Tab: Prodaja
Top: total revenue, from products, from workshops, **for the chosen period**. **Prodaja po mesecima:** selects **Godina** (years with sales and the current one; starts on the current year), **Mesec** (Svi meseci or one month) and **Prikaz** (products and workshops, only products, only workshops), and the total of the period. Two charts side by side (stacked below 900px): the 12 months of the chosen year (the chosen month outlined in amber) and **Prodaja po danima**, one narrow column per day of the chosen month (the amount above the column when it is not 0, also in the hover text; "Izaberite mesec…" when all months are chosen). With both kinds shown, columns are stacked in two colors (products pink, workshops green) with a legend. Everything below follows Godina and Mesec (a line says which period): sections **Proizvodi** and **Radionice** with two numbers (komada prodato, prihod), a table sortable by clicking a column name (again = other direction) and, folded until "Prikaži grafikone" is opened, two charts side by side (best sellers, revenue); products also show the stock now; for workshops also the table "Popunjenost po terminima" (round, date, paid places / places), which is not limited by the period. Days and months are in Serbian time. Under the products table, **Traženi proizvodi** and **Tražene radionice**: a table of the products people asked to be told about with "Obavesti me kada bude dostupno" (requests, still waiting, stock now); all time, not limited by the period.

### Tab: Kupci
One row per e-mail address: name, e-mail, phone, orders, amount spent, cancelled orders and their value, unpaid orders, last order. Sort by amount spent, number of orders, number of cancelled orders, value cancelled, unpaid, last order or name; choose the direction; search by name, e-mail or phone.

### Tables and charts
Section titles (the `h3` headings) and workshop names are highlighted in light pink (a workshop name that is a title is highlighted once). Products are pink and workshops green in every chart; in "Prodaja po mesecima" with both shown, each column is stacked in the two colors (height by money) with a legend above, and hovering a part shows its name and amount.
Only the header row of a table (the column names) is highlighted, in a soft green; the rows below are plain lines with normal-weight text. The tints and chart colors are tokens in `css/base/tokens.css`. Plain HTML/CSS bars (`.bar-chart`, `.column-chart`), no library. Every value is also written as text. Tables scroll sideways on narrow screens; below 600px the bar labels sit above their bars.

**Izvezi u Excel:** a button right of the tabs saves the open tab as an .xlsx file (one sheet per table, as filtered and sorted on the screen, plus sheets with the numbers of the charts: months and days on Prodaja; the orders of every buyer, the cities and the payment ways on Kupci).
