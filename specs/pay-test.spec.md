## Handoff Spec: Test payment (`pages/shop/pay-test.html`)

### Overview
After "Idi na plaćanje" the buyer lands here (`?ref=<secret reference of the order>`). It is a FAKE payment page: no real money moves. It is built like a real gateway page so a real provider can replace it later (`createPayment` and `chargeCard` in `server/routes/payment.js`). Source: `js/shop/pay-test.js`, `css/shop/pay-test.css`, `css/shop/order.css`.

### Layout
Big page title "Plaćanje". A dashed pink banner "PROBNO PLAĆANJE: ovo nije prava naplata…". Then, one of:
1. **Pay box**: order number and total, the countdown "Preostalo vreme za plaćanje" (m:ss, 5 minutes from the order), the card form (Broj kartice, Važi do MM/GG, CVC), "Plati", and a box "Probne kartice" listing the two test cards.
2. **Done**: "Hvala! Plaćanje je uspešno i vaša porudžbina je primljena." with the back link "Nazad na proizvode" (upper left).
3. **Expired**: "Vreme za plaćanje je isteklo i porudžbina je otkazana…" with the back link "Nazad na proizvode" (upper left).

### States and Interactions
| Element | State | Behavior |
|---------|-------|----------|
| Page | Reference unknown / server down | "Plaćanje nije pronađeno ili server nije dostupan." |
| Page | Already paid | Shows Done |
| Page | Time ran out or order cancelled | Shows Expired |
| Plati | Card `4242 4242 4242 4242` | Order becomes paid, e-mails are sent, Done is shown |
| Plati | Card `4000 0000 0000 0002` | Red message "Kartica je odbijena…", the buyer may try again until the time runs out |
| Plati | Other / invalid data | Red message with the reason (16 digits, MM/GG in the future, 3-digit CVC, or "use a test card") |
| Countdown | Reaches 0:00 | Shows Expired (the server cancels the order within `PAYMENT_CHECK_SECONDS`, and refuses payment from that moment) |

### Responsive Behavior
Single column, fields max 750px wide (same as the order form); the test cards box wraps long numbers.

### Accessibility Notes
Result messages use the shared pop-up (`role="status"`). All fields have visible labels; the countdown is plain text.
