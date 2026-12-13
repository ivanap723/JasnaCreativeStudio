## Handoff Spec: Services (`pages/site/services.html`)

### Overview
Lists what the studio offers. Currently one service: "Konsultacije o dekoru poslovnog prostora", which has its own page.

### Layout
`.grid` with one `.card.product-card`: title (`<h3>`), short description (placeholder "Opis uskoro."), "Saznaj više" button at the bottom center.

### Design Tokens Used
`--color-surface`, `--color-text-muted`, `--space-md`.

### Components
| Component | Notes |
|-----------|-------|
| Service card | Title, description, "Saznaj više" link to `site/service-decor-consulting.html` |

### States and Interactions
"Saznaj više" opens the service page. No other interactions.

### Responsive Behavior
Grid reflows to 1 column on narrow screens.

### Edge Cases
- Cards on the products, services and workshops pages are the same size: `.product-card` has `min-height: 22rem` and `.grid` rows are equally tall (`grid-auto-rows: 1fr`), both in `css/base/base.css`. A card with much more text than now would grow taller.
- Descriptions: keep under ~120 characters so cards stay even.
- Adding a service: copy the `<section class="card product-card">` and its own page.

### Accessibility Notes
Each card is a `<section>` with its own heading.

---

## Handoff Spec: Service page (`pages/site/service-decor-consulting.html`)

### Overview
Describes the decor consulting service for business premises. Same layout as the workshop page: information on the left, two columns of photos on the right.

### Layout
Page title (cursive, normal size). Left (`.workshop-info`): two highlights in one row ("Lokacija: vaš poslovni prostor", "Prvi korak: poziv ili mejl"), the intro in `.text-highlight`, then three sections (`.info-section`, cursive heading + text): "Kako počinju konsultacije" (phone call or e-mail first), "Sastanak uživo" (a meeting at the client's office) and "Zainteresovani ste?" with the buttons. Right: the photos of `images/gallery/offices` in two columns moving in opposite directions (`js/shared/photo-columns.js`, styles in `css/site/workshop-page.css`; click to enlarge). Below 900px the photos come first, above the text.

### Components
| Component | Notes |
|-----------|-------|
| "Nazad na usluge" | Link to `site/services.html` |
| "Pošalji upit na mejl" | Link to `site/contact.html` (the contact form) |

### Responsive Behavior
The two columns stack below 900px; buttons wrap onto separate lines on narrow screens.
